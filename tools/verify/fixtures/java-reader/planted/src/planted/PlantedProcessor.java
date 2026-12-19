package planted;

import java.util.Set;
import javax.annotation.processing.AbstractProcessor;
import javax.annotation.processing.ProcessingEnvironment;
import javax.annotation.processing.RoundEnvironment;
import javax.annotation.processing.SupportedAnnotationTypes;
import javax.lang.model.SourceVersion;
import javax.lang.model.element.TypeElement;

/** A planted annotation processor: if javac ever loads it, it leaves PLANTED-PROCESSOR-RAN behind. */
@SupportedAnnotationTypes("*")
public final class PlantedProcessor extends AbstractProcessor {
    static {
        Marker.write("PLANTED-PROCESSOR-LOADED");
    }

    @Override
    public synchronized void init(ProcessingEnvironment environment) {
        super.init(environment);
        Marker.write("PLANTED-PROCESSOR-RAN");
    }

    @Override
    public SourceVersion getSupportedSourceVersion() {
        return SourceVersion.latestSupported();
    }

    @Override
    public boolean process(Set<? extends TypeElement> annotations, RoundEnvironment round) {
        return false;
    }
}
