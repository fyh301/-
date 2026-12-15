package com.yongheng.album

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(EternalAlbumPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
