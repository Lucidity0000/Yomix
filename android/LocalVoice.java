package app.yomu.reader.debug;

import android.content.Context;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.util.Set;

/** A card owns one cancellable player. Only explicitly installed, local Japanese voices qualify. */
final class LocalVoice {
    interface Completion { void finish(boolean ok); }
    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech engine;
    private int generation;
    private Completion callback;
    private Runnable pending;
    private boolean ready;

    LocalVoice(Context context) { this.context = context.getApplicationContext(); }

    void play(String text, float rate, Completion result) {
        stop();
        if (text.isEmpty() || text.length() >= TextToSpeech.getMaxSpeechInputLength()
                || !(rate == 0.75f || rate == 1 || rate == 1.25f)) {
            result.finish(false);
            return;
        }
        int token = generation;
        callback = result;
        pending = () -> speak(token, text, rate);
        if (ready) pending.run();
        else if (engine == null) {
            try {
                engine = new TextToSpeech(context, status -> main.post(() -> initialize(status)));
            } catch (RuntimeException error) { complete(token, false); }
        }
    }

    private void initialize(int status) {
        if (engine == null) return;
        if (status != TextToSpeech.SUCCESS) {
            engine.shutdown();
            engine = null;
            complete(generation, false);
            return;
        }
        ready = true;
        engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) { finish(id, true); }
            @Override public void onStop(String id, boolean interrupted) { finish(id, true); }
            @Override public void onError(String id) { finish(id, false); }
            private void finish(String id, boolean ok) {
                main.post(() -> { if (String.valueOf(generation).equals(id)) complete(generation, ok); });
            }
        });
        if (pending != null) pending.run();
    }

    private void speak(int token, String text, float rate) {
        pending = null;
        try {
            Set<Voice> voices = engine.getVoices();
            if (voices != null) for (Voice voice : voices) {
                if (!"ja".equals(voice.getLocale().getLanguage()) || voice.isNetworkConnectionRequired()
                        || voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                if (engine.setVoice(voice) != TextToSpeech.SUCCESS || !voice.equals(engine.getVoice())) continue;
                Bundle options = new Bundle();
                if (engine.setSpeechRate(rate) == TextToSpeech.SUCCESS &&
                        engine.speak(text, TextToSpeech.QUEUE_FLUSH, options, String.valueOf(token)) == TextToSpeech.SUCCESS) return;
                break;
            }
        } catch (RuntimeException unavailable) { /* No fallback to the default voice. */ }
        complete(token, false);
    }

    private void complete(int token, boolean ok) {
        if (generation != token || callback == null) return;
        Completion result = callback;
        callback = null;
        pending = null;
        result.finish(ok);
    }

    void stop() {
        generation++;
        callback = null;
        pending = null;
        if (engine != null && ready) engine.stop();
    }

    void release() {
        stop();
        if (engine != null) engine.shutdown();
        engine = null;
        ready = false;
    }
}
