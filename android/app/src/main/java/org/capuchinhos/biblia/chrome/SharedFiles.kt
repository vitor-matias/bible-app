package org.capuchinhos.biblia.chrome

import java.io.File
import java.io.IOException

/** Files the reader hands to the share sheet, kept in one cache subfolder. */
internal object SharedFiles {
    /** Under the cache dir; the only folder file_paths.xml exposes. */
    const val DIR = "shared"

    fun isSafeName(name: String) =
        name.isNotEmpty() && '/' !in name && '\\' !in name && ".." !in name

    /** The file written with [text] in UTF-8, or null for an unsafe name or a failed write. */
    fun write(dir: File, name: String, text: String): File? {
        if (!isSafeName(name)) return null
        return try {
            dir.mkdirs()
            File(dir, name).also { it.writeText(text, Charsets.UTF_8) }
        } catch (_: IOException) {
            null
        }
    }
}
