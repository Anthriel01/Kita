package com.anthriel.kita;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(ReadingPlugin.class);
        super.onCreate(state);
    }
}