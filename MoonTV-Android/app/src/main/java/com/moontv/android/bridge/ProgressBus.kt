package com.moontv.android.bridge

/**
 * Hands progress from PlayerActivity to MainActivity, which forwards it to the
 * WebView. If MainActivity is not listening (e.g. it was recreated), messages
 * wait in a small queue and are delivered when it registers again.
 */
object ProgressBus {
    private const val MAX_PENDING = 20
    private val pending = ArrayDeque<String>()
    private var listener: ((String) -> Unit)? = null

    @Synchronized
    fun post(json: String) {
        val l = listener
        if (l != null) {
            l(json)
        } else {
            if (pending.size >= MAX_PENDING) pending.removeFirst()
            pending.addLast(json)
        }
    }

    @Synchronized
    fun register(l: (String) -> Unit) {
        listener = l
        while (pending.isNotEmpty()) l(pending.removeFirst())
    }

    @Synchronized
    fun unregister(l: (String) -> Unit) {
        if (listener === l) listener = null
    }

    @Synchronized
    internal fun reset() {
        listener = null
        pending.clear()
    }
}
