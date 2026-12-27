export const isSafeName = (name:any) => typeof name === "string" && /^[A-Za-z0-9_.][A-Za-z0-9_.-]*$/.test(name) && name !== "." && !name.includes("..");
export const isSafePath = (path:any) => typeof path === "string" && (path === "" || path.replace(/\/$/, "").split("/").every(isSafeName));
export const hasSafeFiles = (project:any) => Array.isArray(project?.files) && project.files.every((file:any) => isSafeName(file.name) && isSafePath(file.path));
