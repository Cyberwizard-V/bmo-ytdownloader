#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `BMO.exe mcp` is how AI agents connect; see agent.rs.
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        siphon::bridge()
    } else {
        siphon::run()
    }
}
