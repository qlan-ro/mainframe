import ExpoModulesCore
import UIKit

public class MvSelectableTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MvSelectableText")

    View(MvSelectableTextView.self) {
      Events("onQuote", "onSize", "onLinkPress")

      Prop("runs") { (view: MvSelectableTextView, value: [SelectableRun]) in
        view.setRuns(value)
      }
      Prop("color") { (view: MvSelectableTextView, value: UIColor) in
        view.textColor = value
      }
      Prop("linkColor") { (view: MvSelectableTextView, value: UIColor) in
        view.linkColor = value
      }
      Prop("codeColor") { (view: MvSelectableTextView, value: UIColor) in
        view.codeColor = value
      }
      Prop("codeBackground") { (view: MvSelectableTextView, value: UIColor) in
        view.codeBackground = value
      }
      Prop("fontSize") { (view: MvSelectableTextView, value: Double) in
        view.fontSize = CGFloat(value)
      }
      Prop("lineHeight") { (view: MvSelectableTextView, value: Double) in
        view.lineHeightPt = CGFloat(value)
      }
      Prop("markerColor") { (view: MvSelectableTextView, value: UIColor) in
        view.markerColor = value
      }
      Prop("fontFamily") { (view: MvSelectableTextView, value: String?) in
        view.fontFamily = (value?.isEmpty ?? true) ? nil : value
      }
      Prop("letterSpacing") { (view: MvSelectableTextView, value: Double) in
        view.letterSpacing = CGFloat(value)
      }
      Prop("wrap") { (view: MvSelectableTextView, value: Bool) in
        view.wrapsLines = value
      }
      Prop("tabStops") { (view: MvSelectableTextView, value: [Double]) in
        view.tabStopLocations = value.map { CGFloat($0) }
      }
    }
  }
}
