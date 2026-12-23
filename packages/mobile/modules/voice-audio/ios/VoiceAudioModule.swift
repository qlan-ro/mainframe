import AVFoundation
import ExpoModulesCore
import UIKit

enum VoiceAudioMode: String, Enumerable {
  /// Live: the microphone and the voice at once, with echo cancelling.
  case call
  /// Exact: one recording. The recorder keeps the category it needs.
  case record
  /// Exact: a reply read aloud, also with the ring switch on silent.
  case playback
}

private let headsets: Set<AVAudioSession.Port> = [
  .bluetoothHFP, .bluetoothA2DP, .bluetoothLE, .headphones, .headsetMic, .usbAudio, .carAudio,
]

public class VoiceAudioModule: Module {
  private let session = AVAudioSession.sharedInstance()
  private var mode: VoiceAudioMode?
  private var speaker: Bool?
  private var observers: [NSObjectProtocol] = []
  private var backgroundTask = UIBackgroundTaskIdentifier.invalid

  public func definition() -> ModuleDefinition {
    Name("VoiceAudio")
    Events("interruption", "route")

    AsyncFunction("start") { (mode: VoiceAudioMode) in
      self.mode = mode
      self.speaker = nil
      self.observe()
      try self.activate()
    }

    /// Takes the session back after a call.
    AsyncFunction("resume") {
      try self.activate()
    }

    AsyncFunction("stop") {
      self.observers.forEach(NotificationCenter.default.removeObserver)
      self.observers = []
      guard self.mode != nil else { return }
      self.mode = nil
      try? self.session.setActive(false, options: .notifyOthersOnDeactivation)
    }

    AsyncFunction("setSpeaker") { (on: Bool) in
      self.speaker = on
      try self.session.overrideOutputAudioPort(on ? .speaker : .none)
    }

    Function("route") { self.route() }

    /// iOS suspends the app a few seconds after it leaves the screen: this buys the time to end a session.
    AsyncFunction("holdBackground") {
      guard self.backgroundTask == .invalid else { return }
      self.backgroundTask = UIApplication.shared.beginBackgroundTask { [weak self] in self?.releaseBackground() }
    }.runOnQueue(.main)

    AsyncFunction("releaseBackground") { self.releaseBackground() }.runOnQueue(.main)

    OnDestroy {
      self.observers.forEach(NotificationCenter.default.removeObserver)
      DispatchQueue.main.async { self.releaseBackground() }
    }
  }

  private func activate() throws {
    switch mode {
    case .call:
      let options: AVAudioSession.CategoryOptions = [.allowBluetoothHFP, .defaultToSpeaker]
      try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
    case .record:
      try session.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothHFP, .defaultToSpeaker])
    case .playback:
      try session.setCategory(.playback, mode: .spokenAudio, options: [])
    case nil:
      return
    }
    try session.setActive(true)
    keepOffEarpiece()
  }

  /// WebRTC sets the category again when its audio starts, which drops `defaultToSpeaker`.
  private func keepOffEarpiece() {
    guard mode == .call, speaker != false, session.currentRoute.outputs.first?.portType == .builtInReceiver else { return }
    try? session.overrideOutputAudioPort(.speaker)
  }

  private func observe() {
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    let interrupted = AVAudioSession.interruptionNotification
    observers.append(center.addObserver(forName: interrupted, object: nil, queue: .main) { [weak self] note in
      let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
      self?.sendEvent("interruption", ["began": raw == AVAudioSession.InterruptionType.began.rawValue])
    })
    let changed = AVAudioSession.routeChangeNotification
    observers.append(center.addObserver(forName: changed, object: nil, queue: .main) { [weak self] note in
      guard let self else { return }
      let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
      let previous = note.userInfo?[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription
      let hadHeadset = previous?.outputs.contains { headsets.contains($0.portType) } ?? false
      let lost = hadHeadset && raw == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue
      if lost { self.speaker = nil }
      self.keepOffEarpiece()
      self.sendEvent("route", self.route().merging(["lostHeadset": lost]) { $1 })
    })
  }

  private func route() -> [String: Any] {
    let output = session.currentRoute.outputs.first?.portType
    let headset = session.availableInputs?.contains { headsets.contains($0.portType) } ?? false
    let onHeadset = output.map(headsets.contains) ?? false
    let name = onHeadset ? "headset" : output == .builtInReceiver ? "earpiece" : "speaker"
    return ["output": name, "headset": headset || onHeadset]
  }

  private func releaseBackground() {
    guard backgroundTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(backgroundTask)
    backgroundTask = .invalid
  }
}
