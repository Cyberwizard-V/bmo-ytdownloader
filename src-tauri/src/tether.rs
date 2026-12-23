//! Ties child processes to the app: Windows ends them when BMO exits, even in a crash.

use std::sync::OnceLock;
use tokio::process::Child;
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

/// The job's handle, kept as a number because raw handles can't be shared between threads.
/// It is never closed on purpose: the system closing it at exit is what ends the children.
static JOB: OnceLock<usize> = OnceLock::new();

fn job() -> usize {
    *JOB.get_or_init(|| unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            size_of_val(&limits) as u32,
        );
        job as usize
    })
}

/// Processes the child starts later are covered too. Failure only costs the exit cleanup.
pub fn tether(child: &Child) {
    if let Some(process) = child.raw_handle() {
        unsafe { AssignProcessToJobObject(job() as _, process as _) };
    }
}
