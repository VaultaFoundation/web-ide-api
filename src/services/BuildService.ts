import execute from "../util/execute";
import { hasSafeFiles, isSafeName } from "../util/safe";
import fs from "fs";
import rimraf from "rimraf";
import { randomUUID } from "crypto";

let localPath:any = null;

export class BuildStatus {
    constructor(public success:boolean, public data: string) {}
}

const deleteProject = (id:string) => {
    try { fs.rmSync(`tmp_projects/${id}/`, { recursive: true }); } catch (error) {}
}
const buildContract = async (id:string): Promise<BuildStatus> => {
    try {
        let project = fs.readFileSync(`tmp_projects/${id}/${id}.json`, 'utf8');
        project = JSON.parse(project);
        return buildContractFromProject(project, id);
    } catch (error) {
        console.error("Missing project files", error);
        return new BuildStatus(false, "Missing project files");
    }
}

const buildContractFromProject = async (project:any, id:string|null = null): Promise<BuildStatus> => {
    if(!id) id = randomUUID() + "-VSCODE";
    if(!isSafeName(id) || !hasSafeFiles(project)) return new BuildStatus(false, "Invalid project id, file name or path");

    // Make new directory for project
    await rimraf(`tmp_projects/${id}/src`);
    try { fs.mkdirSync(`tmp_projects/${id}/`, { recursive: true }); } catch (error) {}
    try { fs.mkdirSync(`tmp_projects/${id}/src`, { recursive: true }); } catch (error) {}
    fs.writeFileSync(`tmp_projects/${id}/${id}.json`, JSON.stringify(project));

    // Write every file and create directories if the file is in a subdirectory
    project.files.forEach((file:any) => {
        if(file.path !== ""){
            try { fs.mkdirSync(`tmp_projects/${id}/src/${file.path}`, { recursive: true }); } catch (error) {}
        }
        fs.writeFileSync(`tmp_projects/${id}/src/${file.path}${file.name}`, file.content);
    });

    return buildContractFromSource(project, id);
}

const executeOptions = { timeout: 60 * 2 * 1000 };


const findContractName = (file:any, allFiles:any) => {
    try {
        const find = (_file:any) => {
            if(_file.content.includes('//contractName:')){
                return _file.content.split("//contractName:")[1].split("\n")[0].trim();
            }
            else if(_file.content.includes('// contractName:')){
                return _file.content.split("// contractName:")[1].split("\n")[0].trim();
            }
            else if(_file.content.includes('CONTRACT')){
                return _file.content.split("CONTRACT")[1].split(":")[0].trim()
            }
            else if(_file.content.includes('[[eosio::contract]]')) {
                return _file.content.split(`[[eosio::contract]]`)[1].split(":")[0].trim();
            }
            else if(_file.content.includes('[[eosio::contract(')) {
                return _file.content.split(`[[eosio::contract("`)[1].split(`")]]`)[0].trim();
            }
        }

        const found = find(file);
        if(found) return found;

        // nothing found in the cpp files, so let's try to find an hpp file with the same name and check that
        const hppFileName = file.name.replace(".entry.cpp", ".hpp").replace(".cpp", ".hpp");
        const hppFile = allFiles.find((x:any) => x.name === hppFileName);
        if(hppFile) {
            const foundInHpp = find(hppFile);
            if(foundInHpp) return foundInHpp;
        }
    } catch (error) {
        console.error("Error splitting file", error, file.name);
        return null;
    }

    return null;
}

const buildContractFromSource = async (project:any, id:string): Promise<BuildStatus> => {

    const hasOnlyOneContract = project.files.filter((x:any) => x.name.endsWith(".cpp")).length === 1;
    const hasEntryContracts = project.files.filter((x:any) => x.name.endsWith(".entry.cpp")).length > 0;

    if(!hasOnlyOneContract && !hasEntryContracts){
        return new BuildStatus(false, "Must have only one contract file in the root or an entry file (<name>.entry.cpp).");
    }

    const buildableFiles = (() => {
        if(hasEntryContracts) return project.files.filter((x:any) => x.name.endsWith(".entry.cpp"));
        return project.files.filter((x:any) => x.name.endsWith(".cpp"));
    })();

    let compiledFiles = [];

    try { fs.mkdirSync(`tmp_projects/${id}/build`, { recursive: true }); } catch (error) {}
    for(const file of fs.readdirSync(`tmp_projects/${id}/build`)) fs.rmSync(`tmp_projects/${id}/build/${file}`);

    let timeTaken = Date.now();
    for(let file of buildableFiles){
        const contractName = findContractName(file, project.files);
        if(!contractName) return new BuildStatus(false, `No contract name found for: ${file.name}. You can try adding a comment to your cpp entry file with the contract name like this: '//contractName:<name>'`);

        if(!isSafeName(contractName)) return new BuildStatus(false, "Invalid contract name");

        const fileName = file.name.replace(".entry.cpp", "").replace(".cpp", "");

        let buildResult:string = await execute(`tmp_projects/${id}`, "cdt-cpp", ["-I", `tmp_projects/${id}/src/include`, "-o", `tmp_projects/${id}/build/${fileName}.wasm`, `tmp_projects/${id}/src/${file.name}`, `--contract=${contractName}`, "--abigen", "--no-missing-ricardian-clause"],
            executeOptions
        ).catch(x => x) as string;
        if(buildResult !== "") {
            if(!localPath) {
                localPath = process.cwd() + `/tmp_projects/${id}`;
                localPath = `\\/`+localPath. replace(/(\r\n|\n|\r)/gm, "").split('/').filter((x:any) => !!x).join('\\/');
            }

            const stripped = buildResult.replace(new RegExp(localPath, "g"), "").replace(new RegExp("/"+id+".cpp", "g"), file.name);
            return new BuildStatus(false, stripped);
        }

    }

    timeTaken = Date.now() - timeTaken;
    console.log(`Time taken to build contract: ${timeTaken}ms`);

    const filesInBuildDir = fs.readdirSync(`tmp_projects/${id}/build`);
    if(filesInBuildDir.length === 0) return new BuildStatus(false, "No files in project's build directory");



    // remove any old zips
    try { fs.readdirSync(`tmp_projects/${id}`).filter(x => x.endsWith(".zip")).forEach(x => fs.rmSync(`tmp_projects/${id}/${x}`)); } catch (error) {
        console.error("Error cleaning old zips", error);
    }
    try {
        const zipped = await execute(`tmp_projects/${id}`, "zip", ["--junk-paths", `${id}.zip`, "-r", "./build"], { ...executeOptions, cwd: `tmp_projects/${id}` });
    } catch (error) {
        console.error("error zipping files", error);
    }

    await rimraf(`tmp_projects/${id}/src`);

    return new BuildStatus(true, id);
}

const downloadProject = async (id:string) => {
    try {
        let project:any = fs.readFileSync(`tmp_projects/${id}/${id}.json`, 'utf8');
        project = JSON.parse(project);

        if(!isSafeName(id) || !hasSafeFiles(project)) return new BuildStatus(false, "Invalid project id, file name or path");

        // Make new directory for project
        try { fs.mkdirSync(`tmp_projects/${id}/src`, { recursive: true }); } catch (error) {}

        // Write every file and create directories if the file is in a subdirectory
        project.files.forEach((file:any) => {
            if(file.path !== "") try { fs.mkdirSync(`tmp_projects/${id}/src/${file.path}`, { recursive: true }); } catch (error) {}
            fs.writeFileSync(`tmp_projects/${id}/src/${file.path}${file.name}`, file.content);
        });

        // zip everything in the src folder into a new zip
        await execute(`tmp_projects/${id}`, "zip", ["project.zip", "-r", "src"], { ...executeOptions, cwd: `tmp_projects/${id}` });
        fs.rmSync(`tmp_projects/${id}/src`, { recursive: true, force: true });

        setTimeout(() => {
            fs.rmSync(`tmp_projects/${id}/project.zip`, { force: true });
        }, 60000);

        return new BuildStatus(true, id);
    } catch (error) {
        console.error("Error downloading project", error);
        return new BuildStatus(false, "Error downloading project")
    }
}

export default {
    buildContract,
    buildContractFromProject,
    deleteProject,
    downloadProject
} as const;
