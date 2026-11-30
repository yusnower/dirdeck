#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let startup_root = args
        .iter()
        .position(|arg| arg == "--root")
        .and_then(|index| args.get(index + 1))
        .cloned();
    if let Some(index) = args.iter().position(|arg| arg == "--preview") {
        match args.get(index + 1) {
            Some(path) => match dirdeck_lib::debug_preview_json(path) {
                Ok(json) => println!("{json}"),
                Err(err) => {
                    eprintln!("preview failed: {err}");
                    std::process::exit(1);
                }
            },
            None => {
                eprintln!("usage: dirdeck --preview <file>");
                std::process::exit(2);
            }
        }
        return;
    }
    if args.iter().any(|arg| arg == "--editors") {
        match dirdeck_lib::debug_editors_json() {
            Ok(json) => println!("{json}"),
            Err(err) => {
                eprintln!("editors failed: {err}");
                std::process::exit(1);
            }
        }
        return;
    }
    if let Some(index) = args.iter().position(|arg| arg == "--git-dump") {
        match args.get(index + 1) {
            Some(path) => match dirdeck_lib::debug_git_json(path) {
                Ok(json) => println!("{json}"),
                Err(err) => {
                    eprintln!("git dump failed: {err}");
                    std::process::exit(1);
                }
            },
            None => {
                eprintln!("usage: dirdeck --git-dump <path>");
                std::process::exit(2);
            }
        }
        return;
    }
    if let Some(index) = args.iter().position(|arg| arg == "--dump") {
        match args.get(index + 1) {
            Some(path) => match dirdeck_lib::debug_tree_json(path) {
                Ok(json) => println!("{json}"),
                Err(err) => {
                    eprintln!("dump failed: {err}");
                    std::process::exit(1);
                }
            },
            None => {
                eprintln!("usage: dirdeck --dump <path>");
                std::process::exit(2);
            }
        }
        return;
    }
    if let Some(index) = args.iter().position(|arg| arg == "--scan") {
        match args.get(index + 1) {
            Some(path) => match dirdeck_lib::debug_scan_json(path) {
                Ok(json) => println!("{json}"),
                Err(err) => {
                    eprintln!("scan failed: {err}");
                    std::process::exit(1);
                }
            },
            None => {
                eprintln!("usage: dirdeck --scan <path>");
                std::process::exit(2);
            }
        }
        return;
    }
    dirdeck_lib::run_with_root(startup_root)
}
