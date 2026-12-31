#!/bin/sh
# Signs an unsigned Release archive for the App Store and packs it, with its
# symbols, as an IPA:
# what Xcode's export does, but through codesign --keychain, so the
# distribution certificate can sit in a keychain outside the search list (a
# CI runner's throwaway one, or a separate one on a developer's Mac).
#
# The team is an individual membership, where only the Account Holder may
# create certificates: Xcode's cloud signing is refused to everyone else, so
# the build is signed with the certificate and App Store profile he made.
#
# Usage: sign-ipa.sh ARCHIVE PROFILE KEYCHAIN OUTPUT_IPA [ASCETIC_PROFILE]
# ASCETIC_PROFILE is the App Store profile of «Modo ascético»'s extension, for
# an archive that has it (docs/ascetic-mode.md).
set -e

ARCHIVE=$1
PROFILE=$2
KEYCHAIN=$3
OUTPUT=$4
ASCETIC_PROFILE=$5

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

ditto "$ARCHIVE/Products/Applications/App.app" "$WORK/Payload/App.app"
cp "$PROFILE" "$WORK/Payload/App.app/embedded.mobileprovision"

# Sign with the profile's own certificate, and grant what the profile allows
# an App Store build. This is the only place shipped builds get entitlements:
# the archive comes here unsigned.
security cms -D -i "$PROFILE" > "$WORK/profile.plist"
APP_ID=$(plutil -extract Entitlements.application-identifier raw -o - "$WORK/profile.plist")
TEAM_ID=$(plutil -extract TeamIdentifier.0 raw -o - "$WORK/profile.plist")

# codesign would sign without it, and App Store Connect refuse the build later.
if ! plutil -extract 'Entitlements.com\.apple\.developer\.associated-domains' raw -o - "$WORK/profile.plist" > /dev/null 2>&1; then
  echo "The profile doesn't allow Associated Domains: enable the capability on the App ID, regenerate the App Store profile and update IOS_PROFILE_BASE64 (docs/ios.md, Universal Links)." >&2
  exit 1
fi

# The SHA-1 of each certificate the profile $1 (as a plist) lists.
certificates() {
  INDEX=0
  while CERT=$(plutil -extract "DeveloperCertificates.$INDEX" raw -o - "$1" 2> /dev/null); do
    printf '%s' "$CERT" | base64 --decode | shasum -a 1 | cut -d ' ' -f 1 | tr 'a-f' 'A-F'
    INDEX=$((INDEX + 1))
  done
}

# A profile can list more than one certificate (the old and the new while
# one is renewed): sign with the first whose identity is in the keychain.
KEYCHAIN_IDENTITIES=$(security find-identity -v -p codesigning "$KEYCHAIN" |
  awk '{ print toupper($2) }')
IDENTITY=
for sha1 in $(certificates "$WORK/profile.plist"); do
  if printf '%s\n' "$KEYCHAIN_IDENTITIES" | grep -qxF "$sha1"; then
    IDENTITY=$sha1
    break
  fi
done
if [ -z "$IDENTITY" ]; then
  echo "None of the profile's certificates has a signing identity in $KEYCHAIN." >&2
  exit 1
fi

cat > "$WORK/entitlements.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>application-identifier</key>
	<string>$APP_ID</string>
	<key>beta-reports-active</key>
	<true/>
	<key>com.apple.developer.associated-domains</key>
	<array>
		<string>applinks:biblia.capuchinhos.org</string>
	</array>
	<key>com.apple.developer.team-identifier</key>
	<string>$TEAM_ID</string>
	<key>get-task-allow</key>
	<false/>
</dict>
</plist>
EOF

# iCloud key-value storage (the notes' sync), from the day the App Store
# profile allows it: without it the build is signed as before and the sync
# does nothing.
if plutil -extract 'Entitlements.com\.apple\.developer\.ubiquity-kvstore-identifier' raw -o - "$WORK/profile.plist" > /dev/null 2>&1; then
  plutil -insert 'com\.apple\.developer\.ubiquity-kvstore-identifier' -string "$APP_ID" "$WORK/entitlements.plist"
  echo "iCloud key-value storage: on."
else
  echo "iCloud key-value storage: off, the profile doesn't allow it (docs/ios.md)."
fi

# «Modo ascético», in the archives made with it: the app and its extension both
# need Family Controls and the group they share, each from its own profile.
MONITOR=$WORK/Payload/App.app/PlugIns/AsceticMonitor.appex
if [ -d "$MONITOR" ]; then
  if [ ! -s "$ASCETIC_PROFILE" ]; then
    echo "The archive has «Modo ascético» but its extension's profile is missing: set IOS_ASCETIC_PROFILE_BASE64 (docs/ascetic-mode.md)." >&2
    exit 1
  fi
  cp "$ASCETIC_PROFILE" "$MONITOR/embedded.mobileprovision"
  security cms -D -i "$ASCETIC_PROFILE" > "$WORK/ascetic-profile.plist"
  GROUP=group.$(plutil -extract CFBundleIdentifier raw -o - "$WORK/Payload/App.app/Info.plist")
  MONITOR_ID=$TEAM_ID.$(plutil -extract CFBundleIdentifier raw -o - "$MONITOR/Info.plist")
  if [ "$(plutil -extract Entitlements.application-identifier raw -o - "$WORK/ascetic-profile.plist")" != "$MONITOR_ID" ]; then
    echo "The extension's profile is not for $MONITOR_ID." >&2
    exit 1
  fi
  # codesign would sign it all the same, and App Store Connect refuse the build.
  if ! certificates "$WORK/ascetic-profile.plist" | grep -qxF "$IDENTITY"; then
    echo "The extension's profile doesn't list the certificate the app is signed with: regenerate it and update IOS_ASCETIC_PROFILE_BASE64 (docs/ascetic-mode.md)." >&2
    exit 1
  fi
  for profile in profile ascetic-profile; do
    if [ "$(plutil -extract 'Entitlements.com\.apple\.developer\.family-controls' raw -o - "$WORK/$profile.plist" 2> /dev/null)" != true ] ||
      ! plutil -extract 'Entitlements.com\.apple\.security\.application-groups' json -o - "$WORK/$profile.plist" 2> /dev/null | grep -qF "\"$GROUP\""; then
      echo "$profile.plist doesn't allow Family Controls and $GROUP: enable both on its App ID and regenerate the profile (docs/ascetic-mode.md)." >&2
      exit 1
    fi
  done
  cat > "$WORK/ascetic.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>application-identifier</key>
	<string>$MONITOR_ID</string>
	<key>beta-reports-active</key>
	<true/>
	<key>com.apple.developer.team-identifier</key>
	<string>$TEAM_ID</string>
	<key>get-task-allow</key>
	<false/>
</dict>
</plist>
EOF
  for entitlements in entitlements ascetic; do
    plutil -insert 'com\.apple\.developer\.family-controls' -bool true "$WORK/$entitlements.plist"
    plutil -insert 'com\.apple\.security\.application-groups' -json "[\"$GROUP\"]" "$WORK/$entitlements.plist"
  done
  codesign --force --sign "$IDENTITY" --keychain "$KEYCHAIN" \
    --entitlements "$WORK/ascetic.plist" --generate-entitlement-der "$MONITOR"
  echo "Modo ascético: on."
fi

# Capacitor 9 is linked into the app: there may be no frameworks.
for framework in "$WORK"/Payload/App.app/Frameworks/*.framework; do
  [ -e "$framework" ] || continue
  codesign --force --sign "$IDENTITY" --keychain "$KEYCHAIN" --generate-entitlement-der "$framework"
done
codesign --force --sign "$IDENTITY" --keychain "$KEYCHAIN" \
  --entitlements "$WORK/entitlements.plist" --generate-entitlement-der \
  "$WORK/Payload/App.app"
codesign --verify --deep --strict "$WORK/Payload/App.app"

# Ship the archive's symbols in the IPA, as Xcode's export does when it uploads
# symbols, so App Store Connect and Organizer symbolicate crash reports.
# symbols skips an input it can't read and still exits 0, so check that every
# binary in the app got its file.
mkdir "$WORK/Symbols"
xcrun symbols -noTextInSOD -noDaemon -arch all -symbolsPackageDir "$WORK/Symbols" \
  "$ARCHIVE"/dSYMs/*.dSYM/Contents/Resources/DWARF/*
for binary in "$WORK/Payload/App.app/App" "$MONITOR/AsceticMonitor" "$WORK"/Payload/App.app/Frameworks/*.framework; do
  # Only what this app never had may be missing: not a program it should hold.
  case $binary in
    "$MONITOR"/*) [ -d "$MONITOR" ] || continue ;;
    *.framework) [ -e "$binary" ] || continue ;;
  esac
  if [ -d "$binary" ]; then
    binary="$binary/$(basename "$binary" .framework)"
  fi
  UUIDS=$(dwarfdump --uuid "$binary")
  for uuid in $(printf '%s\n' "$UUIDS" | cut -d ' ' -f 2); do
    if [ ! -f "$WORK/Symbols/$uuid.symbols" ]; then
      echo "No dSYM in $ARCHIVE/dSYMs matches $binary ($uuid)." >&2
      exit 1
    fi
  done
done

rm -f "$OUTPUT"
(cd "$WORK" && zip -qry App.ipa Payload Symbols)
mv "$WORK/App.ipa" "$OUTPUT"
