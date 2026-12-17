package org.capuchinhos.biblia.chrome

import java.io.File
import java.io.IOException
import java.io.InputStream

/** Files the reader hands to the share sheet, kept in one cache subfolder. */
internal object SharedFiles {
    /** Under the cache dir; the only folder file_paths.xml exposes. */
    const val DIR = "shared"

    fun isSafeName(name: String) =
        name.isNotEmpty() && '/' !in name && '\\' !in name && ".." !in name

    /** The most «Restaurar» reads, as the web's BACKUP_MAX_BYTES. */
    const val RESTORE_MAX_BYTES = 5_000_000

    /**
     * [input]'s text in UTF-8, or null when it is over [max] bytes (it stops
     * reading once past them, whatever size the provider claims) or can't be read.
     */
    fun readText(input: InputStream, max: Int = RESTORE_MAX_BYTES): String? = try {
        input.use {
            // Not readNBytes: that is API 33.
            val out = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(64 * 1024)
            while (out.size() <= max) {
                val read = it.read(buffer)
                if (read < 0) break
                out.write(buffer, 0, read)
            }
            // A leading BOM only, as the web's File.text() drops it: JSON.parse refuses it.
            if (out.size() > max) null else out.toString(Charsets.UTF_8.name()).removePrefix("\uFEFF")
        }
    } catch (_: IOException) {
        null
    }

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
