package android.os;

/** android.jar's throws in unit tests, and Compose's runtime calls it to compose anything (WithoutSavedStateTest). */
public final class Trace {
    private Trace() {}

    public static void beginSection(String name) {}

    public static void endSection() {}
}
