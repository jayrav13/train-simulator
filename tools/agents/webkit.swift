// Takes the pictures of a plan in WebKit, the engine of Safari, without a window on the screen. Started by camera.mjs, which also holds the turn.
import WebKit

struct Shot: Decodable { let name: String; let js: String?; let wait: Double? }
struct Plan: Decodable { let url, out, loaded: String; let width, height: Double; let before: String?; let shots: [Shot] }
let plan = try! JSONDecoder().decode(Plan.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
setvbuf(stdout, nil, _IOLBF, 0)
func quit(_ why: String) -> Never { print("FAILED: \(why)"); exit(1) }

// What comes before the page's own code:
// 1. No sound can leave it: whatever is joined to the loudspeakers goes nowhere. The page is muted as a whole too, below.
// 2. The game draws one pixel for each of the picture, not four as on a sharp screen.
// 3. Errors are told.
let ahead = """
{ const join = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) { return to instanceof AudioDestinationNode ? to : join.call(this, to, ...rest); };
  HTMLMediaElement.prototype.play = () => Promise.reject(new Error('silent'));
  Object.defineProperty(window, 'devicePixelRatio', { value: 1 });
  const tell = (t) => webkit.messageHandlers.errors.postMessage(String(t));
  addEventListener('error', (e) => tell(e.message)); addEventListener('unhandledrejection', (e) => tell(e.reason));
  const old = console.error; console.error = (...a) => { tell(a.join(' ')); old(...a); }; }
"""

@MainActor final class Camera: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
  let view: WKWebView
  let window: NSWindow
  override init() {
    let c = WKWebViewConfiguration()
    c.websiteDataStore = .nonPersistent()
    c.userContentController.addUserScript(WKUserScript(source: ahead, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    let box = NSRect(x: 0, y: 0, width: plan.width, height: plan.height)
    view = WKWebView(frame: box, configuration: c)
    window = NSWindow(contentRect: box, styleMask: .borderless, backing: .buffered, defer: false)
    window.contentView = view
    super.init()
    c.userContentController.add(self, name: "errors")
    view.navigationDelegate = self
    let mute = NSSelectorFromString("_setPageMuted:")
    guard view.responds(to: mute) else { quit("this WebKit cannot be muted") }
    typealias Number = @convention(c) (AnyObject, Selector, UInt) -> Void
    unsafeBitCast(view.method(for: mute), to: Number.self)(view, mute, 1)
    // A page that WebKit takes for hidden gets no frames and its animations stand still, which looks like faults of the game.
    // So it has a window, clear and far outside every screen, and is not asked whether anything covers that.
    let cover = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
    guard view.responds(to: cover) else { quit("this WebKit draws only what is seen") }
    typealias Yes = @convention(c) (AnyObject, Selector, Bool) -> Void
    unsafeBitCast(view.method(for: cover), to: Yes.self)(view, cover, false)
    c.preferences.inactiveSchedulingPolicy = .none
    window.alphaValue = 0
    window.ignoresMouseEvents = true
    window.setFrameOrigin(NSPoint(x: -20_000, y: -20_000))
    window.orderBack(nil)
  }
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print("error: \(m.body)") }
  func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { quit("\(plan.url): \(e.localizedDescription)") }
  func webViewWebContentProcessDidTerminate(_ v: WKWebView) { quit("the page crashed") }

  func run(_ js: String) async throws -> Any? { try await view.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page) }
  func rest(_ ms: Double) async { try? await Task.sleep(nanoseconds: UInt64(ms * 1e6)) }
  func told(_ e: Error) -> String { ((e as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String) ?? e.localizedDescription }

  func work() async {
    view.load(URLRequest(url: URL(string: plan.url)!))
    let end = Date().addingTimeInterval(90)
    while true {
      await rest(400)
      if Date() > end { quit("the game did not load within 90 s") }
      guard let said = try? await run(plan.loaded) as? String else { continue }
      if said.isEmpty { break }
      quit("the game did not load: \(said)")
    }
    // The page and its graphics are programs of the system. They make way for others as this one does, where WebKit tells their numbers.
    for name in ["_webProcessIdentifier", "_gpuProcessIdentifier"] where view.responds(to: NSSelectorFromString(name)) {
      if let pid = view.value(forKey: name) as? Int32, pid > 0 { setpriority(PRIO_PROCESS, id_t(pid), 15) }
    }
    await rest(3000)
    if let js = plan.before { do { print("before:", try await run(js) ?? "") } catch { print("before: FAILED: \(told(error))") } }
    var failed = false
    for shot in plan.shots {
      var said: Any = ""
      if let js = shot.js { do { said = try await run(js) ?? "" } catch { said = "FAILED: \(told(error))"; failed = true } }
      await rest(shot.wait ?? 1500)
      let how = WKSnapshotConfiguration()
      how.snapshotWidth = NSNumber(value: plan.width / (window.screen ?? NSScreen.main)!.backingScaleFactor)
      if let t = try? await view.takeSnapshot(configuration: how).tiffRepresentation, let b = NSBitmapImageRep(data: t), let jpeg = b.representation(using: .jpeg, properties: [.compressionFactor: 0.88]) {
        try? jpeg.write(to: URL(fileURLWithPath: "\(plan.out)/\(shot.name).jpg"))
        print("\(shot.name): \(said)")
      } else { print("\(shot.name): FAILED: no picture"); failed = true }
    }
    exit(failed ? 1 : 0)
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let camera = MainActor.assumeIsolated { Camera() }
// It ends with whoever started it, and after four minutes in any case.
let parent = getppid()
Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in if getppid() != parent { exit(1) } }
Timer.scheduledTimer(withTimeInterval: 240, repeats: false) { _ in quit("took more than 4 minutes") }
Task { @MainActor in await camera.work() }
app.run()
