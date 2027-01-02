package com.anthriel.kita;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        // A recreated activity still carries its old VIEW intent; do not import that file again.
        if (state != null) setIntent(new Intent(Intent.ACTION_MAIN));
        registerPlugin(DocumentsPlugin.class);
        registerPlugin(ReadingPlugin.class);
        registerPlugin(NarrationPlugin.class);
        super.onCreate(state);
    }
}