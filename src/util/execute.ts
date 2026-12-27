import childProcess from "child_process";
import { isSandboxOn, sandboxArgs } from "./sandbox";

const execute = (project:string, file:string, args:string[], options:childProcess.ExecFileOptions = {timeout:60*1000}):Promise<string> => new Promise((res, rej) => {
    const sandboxed = isSandboxOn();
    const command = sandboxed ? "bwrap" : file;
    const commandArgs = sandboxed ? [...sandboxArgs(project, String(options.cwd || ".")), file, ...args] : args;

    // bwrap needs the clean environment too: the sandbox can read it in /proc/1/environ
    childProcess.execFile(command, commandArgs, { ...options, env: { PATH: process.env.PATH } }, (err, stdout, stderr) => {
        if (!err) return res(String(stdout));
        if ((err as any).code !== "ENOENT" && !(sandboxed && String(stderr).startsWith("bwrap: "))) return rej(stderr);

        console.error(`Could not start ${file}:`, stderr || err.message);
        rej(`The server could not start ${file}${sandboxed ? " in the build sandbox" : ""}. This is a fault of the server, not of your project.`);
    });
});

export default execute;
