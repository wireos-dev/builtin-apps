//! Runs the calculator for a host at the other end of standard input, such
//! as the WireOS launcher.

fn main() {
    if let Err(error) = viewwire_sdk::serve::serve_on_stdin(calculator::Calculator::new()) {
        eprintln!("calculator: {error}");
        std::process::exit(1);
    }
}
