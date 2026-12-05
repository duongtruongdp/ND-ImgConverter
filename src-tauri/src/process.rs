use std::ffi::OsStr;
use std::process::Command;

/// Configure child processes that belong to the media/runtime subsystem.
///
/// Windows GUI builds must not create a transient console window for bundled
/// command-line engines. Stdout/stderr remain piped by each caller, so this
/// only changes process-window behavior and leaves lifecycle handling intact.
pub(crate) fn command<S: AsRef<OsStr>>(program: S) -> Command {
    let mut command = Command::new(program);
    configure(&mut command);
    command
}

pub(crate) fn configure(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
}
