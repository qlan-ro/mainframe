package ro.qlan.mainframe.voiceaudio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.types.Enumerable

enum class VoiceAudioMode(val value: String) : Enumerable {
  CALL("call"),
  RECORD("record"),
  PLAYBACK("playback"),
}

private val HEADSETS = setOf(
  AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
  AudioDeviceInfo.TYPE_BLE_HEADSET,
  AudioDeviceInfo.TYPE_WIRED_HEADSET,
  AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
  AudioDeviceInfo.TYPE_USB_HEADSET,
)

class VoiceAudioModule : Module() {
  private val audio by lazy {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  }
  private var mode: VoiceAudioMode? = null
  private var focus: AudioFocusRequest? = null
  private var speaker = false

  private val devices = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(added: Array<AudioDeviceInfo>) {
      if (added.any { it.type in HEADSETS }) changed(lost = false)
    }

    override fun onAudioDevicesRemoved(removed: Array<AudioDeviceInfo>) {
      if (removed.any { it.type in HEADSETS }) changed(lost = !speaker)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceAudio")
    Events("interruption", "route")

    AsyncFunction("start") { next: VoiceAudioMode ->
      release()
      mode = next
      speaker = headset() == null
      activate()
      audio.registerAudioDeviceCallback(devices, Handler(Looper.getMainLooper()))
    }

    AsyncFunction("resume") { activate() }
    AsyncFunction("stop") { release() }

    AsyncFunction("setSpeaker") { on: Boolean ->
      speaker = on
      applyRoute()
      sendEvent("route", route() + ("lostHeadset" to false))
    }

    Function("route") { route() }

    // Android keeps the app running long enough by itself.
    AsyncFunction("holdBackground") { }
    AsyncFunction("releaseBackground") { }

    OnDestroy { release() }
  }

  private fun activate() {
    val current = mode ?: return
    focus?.let(audio::abandonAudioFocusRequest)
    val call = current == VoiceAudioMode.CALL
    val usage = if (call) AudioAttributes.USAGE_VOICE_COMMUNICATION else AudioAttributes.USAGE_ASSISTANT
    val attributes = AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setAudioAttributes(attributes)
      .setOnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_GAIN) sendEvent("interruption", mapOf("began" to false))
        else if (change != AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) sendEvent("interruption", mapOf("began" to true))
      }
      .build()
      .also(audio::requestAudioFocus)
    if (!call) return
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    applyRoute()
  }

  private fun release() {
    if (mode == null) return
    audio.unregisterAudioDeviceCallback(devices)
    if (mode == VoiceAudioMode.CALL) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice() else legacyRoute(speaker = false, headset = false)
      audio.mode = AudioManager.MODE_NORMAL
    }
    focus?.let(audio::abandonAudioFocusRequest)
    focus = null
    mode = null
  }

  private fun changed(lost: Boolean) {
    speaker = headset() == null
    applyRoute()
    sendEvent("route", route() + ("lostHeadset" to lost))
  }

  private fun applyRoute() {
    if (mode != VoiceAudioMode.CALL) return
    val headset = headset()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return legacyRoute(speaker, headset != null && !speaker)
    val wanted = when {
      speaker -> AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
      headset != null -> headset
      else -> AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
    }
    audio.availableCommunicationDevices.find { it.type == wanted }?.let(audio::setCommunicationDevice)
  }

  @Suppress("DEPRECATION")
  private fun legacyRoute(speaker: Boolean, headset: Boolean) {
    audio.isSpeakerphoneOn = speaker
    if (headset) audio.startBluetoothSco() else audio.stopBluetoothSco()
    audio.isBluetoothScoOn = headset
  }

  private fun headset(): Int? {
    val found = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.availableCommunicationDevices
    else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    return found.map { it.type }.firstOrNull { it in HEADSETS }
  }

  private fun route(): Map<String, Any> {
    val headset = headset() != null
    val output = if (speaker) "speaker" else if (headset) "headset" else "earpiece"
    return mapOf("output" to output, "headset" to headset)
  }
}
