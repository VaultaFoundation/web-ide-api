import path from "path";

export const isSandboxOn = () => process.env.SANDBOX !== "off";

export const sandboxArgs = (project:string, workingDirectory:string) => {
    const projectPath = path.resolve(project);
    const extraPaths = (process.env.SANDBOX_EXTRA_PATHS || "").split(":").filter(x => !!x);

    return [
        "--unshare-all", "--unshare-user", "--cap-drop", "ALL", "--new-session", "--die-with-parent",
        ...["/usr", "/bin", "/lib", "/lib64"].flatMap(x => ["--ro-bind-try", x, x]),
        "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp",
        ...extraPaths.flatMap(x => ["--ro-bind", x, x]),
        // hides the API folder when it is under /usr or an extra path
        "--tmpfs", process.cwd(),
        "--bind", projectPath, projectPath,
        "--chdir", path.resolve(workingDirectory),
        "--"
    ];
}
