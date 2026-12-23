import XCTest

final class TryTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "app.clipforge.ios.SIDELOAD01")
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() { continueAfterFailure = true }

    func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name; a.lifetime = .keepAlways
        add(a)
    }

    func texts() -> String { app.staticTexts.allElementsBoundByIndex.prefix(40).map(\.label).joined(separator: " | ") }

    func logIn(_ email: String, _ password: String) {
        app.buttons["Continue with email"].tap()
        let e = app.textFields["Email"]
        XCTAssertTrue(e.waitForExistence(timeout: 10))
        e.tap(); e.typeText(email)
        let p = app.secureTextFields["Password"]
        p.tap(); p.typeText(password)
        app.buttons["Log in"].tap()
    }

    // The app as it ships, with the bundle ID changed the way Sideloadly does.
    func test1_realFirebase() {
        app.launch()
        XCTAssertTrue(app.buttons["Continue with Google"].waitForExistence(timeout: 60))
        shot("1-sign-in")
        XCTAssertFalse(app.buttons["Continue with Apple"].exists, "Apple button should be hidden")
        logIn("nobody-sideload-check@example.com", "not-a-real-password")
        let alert = app.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 30))
        let said = alert.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " | ")
        print("RESULT email alert: \(said)")
        shot("2-wrong-password")
        XCTAssertTrue(said.contains("Wrong email or password"), said)
        alert.buttons.firstMatch.tap()
    }

    func test2_google() {
        app.launch()
        let g = app.buttons["Continue with Google"]
        XCTAssertTrue(g.waitForExistence(timeout: 60))
        g.tap()
        let go = springboard.buttons["Continue"]
        XCTAssertTrue(go.waitForExistence(timeout: 20), "no system sign-in prompt")
        shot("3-google-prompt")
        go.tap()
        sleep(20)
        shot("4-google-page")
        print("RESULT google page: \(app.webViews.staticTexts.allElementsBoundByIndex.prefix(30).map(\.label).joined(separator: " | "))")
        XCTAssertEqual(app.state, .runningForeground)
    }

    func dismissSavePassword() {
        for a in [app, springboard] {
            let b = a.buttons["Not Now"]
            if b.waitForExistence(timeout: 4) { b.tap() }
        }
    }

    func tab(_ name: String) {
        app.buttons.matching(NSPredicate(format: "label == %@", name)).allElementsBoundByIndex.last?.tap()
        sleep(4)
    }

    // Local stand-ins from here on: the Firebase emulator and a pretend server.
    func test3_quota() {
        app.launchEnvironment = ["CF_EMU": "1", "CF_API": "http://127.0.0.1:4000/quota"]
        app.launch()
        XCTAssertTrue(app.buttons["Continue with email"].waitForExistence(timeout: 60))
        logIn("t@example.com", "password1")
        dismissSavePassword()
        XCTAssertTrue(app.staticTexts["Couldn't load your projects"].waitForExistence(timeout: 30), texts())
        shot("5-quota-home")
        for t in ["Calendar", "Create", "Assistant", "Account"] {
            tab(t); shot("6-quota-\(t)")
            print("RESULT quota \(t): \(texts())")
            if app.alerts.firstMatch.exists { app.alerts.firstMatch.buttons.firstMatch.tap() }
        }
        XCTAssertEqual(app.state, .runningForeground)
    }

    func test4_working() {
        app.launchEnvironment = ["CF_EMU": "1", "CF_API": "http://127.0.0.1:4000/ok"]
        app.launch()
        // Still signed in from the last test.
        let project = app.staticTexts["Test podcast"]
        XCTAssertTrue(project.waitForExistence(timeout: 60), texts())
        shot("7-home")
        for t in ["Calendar", "Create", "Assistant", "Account", "Home"] { tab(t); shot("8-\(t)") }
        project.tap()
        let clip = app.staticTexts["Test clip c1"]
        XCTAssertTrue(clip.waitForExistence(timeout: 20), texts())
        sleep(2); shot("9-project")
        clip.press(forDuration: 1.5)
        shot("10-clip-menu")
        let edit = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Edit'")).firstMatch
        if edit.waitForExistence(timeout: 5) {
            edit.tap(); sleep(12); shot("11-editor")
            print("RESULT editor: \(texts())")
        } else { XCTFail("no Edit in the clip menu") }
        XCTAssertEqual(app.state, .runningForeground)
    }

    func test5_player() {
        app.launchEnvironment = ["CF_EMU": "1", "CF_API": "http://127.0.0.1:4000/ok"]
        app.launch()
        let project = app.staticTexts["Test podcast"]
        XCTAssertTrue(project.waitForExistence(timeout: 60))
        project.tap()
        let play = app.buttons["Play all"]
        XCTAssertTrue(play.waitForExistence(timeout: 20))
        play.tap(); sleep(6); shot("12-player")
        XCTAssertEqual(app.state, .runningForeground)
    }
}
