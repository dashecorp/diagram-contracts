package planted;

import com.sun.source.util.JavacTask;
import com.sun.source.util.Plugin;

/** A planted javac plugin that asks to start by itself: if javac ever loads it, it leaves PLANTED-PLUGIN-RAN behind. */
public final class PlantedPlugin implements Plugin {
    static {
        Marker.write("PLANTED-PLUGIN-LOADED");
    }

    @Override
    public String getName() {
        return "Planted";
    }

    @Override
    public void init(JavacTask task, String... args) {
        Marker.write("PLANTED-PLUGIN-RAN");
    }

    @Override
    public boolean autoStart() {
        return true;
    }
}
