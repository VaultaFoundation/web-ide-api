require('dotenv').config();
import BuildQueueService from "./BuildQueueService";
import {ChainDefinition, PrivateKey} from "@wharfkit/session";
import {Session, Serializer, ABI, Chains} from "@wharfkit/session"
import { WalletPluginPrivateKey } from "@wharfkit/wallet-plugin-privatekey"
import {TransactPluginResourceProvider} from '@wharfkit/transact-plugin-resource-provider'
import { isSafeName } from "../util/safe";
import fs from 'fs';
import "isomorphic-fetch";

const accountCreator:string = process.env.TESTNET_ACCOUNT!;
const accountCreatorPrivateKey:string = process.env.TESTNET_ACCOUNT_KEY!;
const publicKey = PrivateKey.from(accountCreatorPrivateKey).toPublic().toLegacyString();
const walletPlugin = new WalletPluginPrivateKey(accountCreatorPrivateKey)

const sessionOpts = {
    transactPlugins: [
        new TransactPluginResourceProvider(),
    ],
};

const testnet = ChainDefinition.from({
    id: 'fd9a91e770f68244eaa61265434155a01f14a63a93d37d87e771973149277eb8',
    url: 'https://api.testnet-1.vaulta.com/',
})

const getSession = (network:string) => {
    switch(network){
        case "jungle":
            return new Session({
                actor: accountCreator,
                permission: "active",
                chain: Chains.Jungle4,
                walletPlugin,
            }, sessionOpts);
        case "devnet":
            return new Session({
                actor: accountCreator,
                permission: "active",
                chain: testnet,
                walletPlugin,
            }, sessionOpts);
        default:
            throw new Error("Unknown network: " + network);

    }
}

const powerup = (account:any) => [{
    account: 'core.vaulta',
    name: 'powerup',
    authorization: [{
        actor: accountCreator,
        permission: 'active',
    }],
    data: {
        payer: accountCreator,
        receiver: account,
        days: 1,
        net_frac: 100000000000,
        cpu_frac: 100000000000,
        max_payment: '8.0000 A',
    },
}];

export class ChainStatus {
    constructor(public success:boolean, public data: any) {}
}

export default class ChainService {
    private session: Session;

    constructor(network:string) {
        this.session = getSession(network);
    }

    spamFaucet() {
        setInterval(async () => {
            const result = await this.session.transact({
                actions: [{
                    account: 'eosio.faucet',
                    name: 'send',
                    authorization: [{
                        actor: accountCreator,
                        permission: 'active',
                    }],
                    data: {
                        to: accountCreator,
                        nonce: null
                    },
                }]
            }).catch((error:any) => {});
        }, 1000);
    }

    generateAccountName(): string {
        const regex = /(^[a-z1-5.]{0,11}[a-z1-5]$)|(^[a-z1-5.]{12}[a-j1-5]$)/;
        let accountName = "";
        while(!accountName.match(regex)){
            accountName = `${Math.random().toString(36).substring(2, 15)}${Math.random().toString(36).substring(2, 15)}`.substring(0, 12);
        }
        return accountName;
    }

    async accountExists(accountName:string): Promise<boolean> {
        return await this.session.client.v1.chain.get_account(accountName).then((result:any) => {
            return true;
        }).catch((error:any) => {
            return false;
        });
    }

    async findAvailableName(): Promise<string> {
        let accountName = this.generateAccountName();
        while(await this.accountExists(accountName)){
            accountName = this.generateAccountName();
        }
        return accountName;
    }

    async createTestnetAccount(): Promise<string> {
        const accountName = await this.findAvailableName();
        const created = await this.session.transact({
            actions:[...powerup(accountCreator),{
                account: 'core.vaulta',
                name: 'newaccount2',
                authorization: [{
                    actor: accountCreator,
                    permission: 'active',
                }],
                data: {
                    creator: accountCreator,
                    name: accountName,
                    key: publicKey
                },
            },{
                account: 'core.vaulta',
                name: 'buyrambytes',
                authorization: [{
                    actor: accountCreator,
                    permission: 'active',
                }],
                data: {
                    payer: accountCreator,
                    receiver: accountName,
                    bytes: 3000,
                },
            }]
        })

        return accountName;
    }

    async addCodePermissionToAccount(account:string){
        // Add eosio.code permission to active permission
        const result = await this.session.transact({
            actions: [...powerup(account),{
                account: 'core.vaulta',
                name: 'updateauth',
                authorization: [{
                    actor: account,
                    permission: 'active',
                }],
                data: {
                    account: account,
                    permission: 'active',
                    parent: 'owner',
                    auth: {
                        threshold: 1,
                        keys: [
                            {
                                key: publicKey,
                                weight: 1
                            }
                        ],
                        accounts: [
                            {
                                permission: {
                                    actor: account,
                                    permission: 'eosio.code'
                                },
                                weight: 1

                            }
                        ],
                        waits: []
                    }
                }
            }]
        });
    }

    async trySetContract(account:string, wasm:any, abi:any, tries:number = 0): Promise<boolean|string> {
        const estimatedRam = (wasm.length * 10) + JSON.stringify(abi).length + 100;
        const result = await this.session.transact({
            actions: [...powerup(account),{
                account: 'core.vaulta',
                name: 'buyrambytes',
                authorization: [{
                    actor: accountCreator,
                    permission: 'active',
                }],
                data: {
                    payer: accountCreator,
                    receiver: account,
                    bytes: estimatedRam,
                },
            },{
                account: 'core.vaulta',
                name: 'setcode',
                authorization: [{
                    actor: account,
                    permission: 'active',
                }],
                data: {
                    account: account,
                    vmtype: 0,
                    vmversion: 0,
                    code: wasm,
                },
            },{
                account: 'core.vaulta',
                name: 'setabi',
                authorization: [{
                    actor: account,
                    permission: 'active',
                }],
                data: {
                    account: account,
                    abi: Serializer.encode({
                        object: abi,
                        type: ABI
                    }),
                },
            }]
        }).then((result:any) => {
            return true;
        }).catch((error:any): any => {
            console.error("error deploying contract to testnet", error);
            if(!!error.message){
                return error.message;
            }
            return error;
        });

        if(result === true){
            return true;
        }

        return result;
    }

    async setContract(account:string, id:string, contract:string): Promise<boolean|string> {
        let wasm:any;
        let abi:any;

        try {
            wasm = fs.readFileSync(`tmp_projects/${id}/build/${contract}.wasm`).toString('hex');
        } catch (error) {
            throw new Error("You must build your project before deploying it");
        }

        try {
            abi = JSON.parse(fs.readFileSync(`tmp_projects/${id}/build/${contract}.abi`, 'utf8'))
        } catch (error) {
            throw new Error("You must build your project before deploying it");
        }

        return this.trySetContract(account, wasm, abi);
    }

    async deployProjectToTestnet(id:string, contract:string, build:boolean): Promise<ChainStatus> {
        if(!isSafeName(id) || !isSafeName(contract)) return new ChainStatus(false, "Invalid project id or contract name");

        try {
            if(build) {
                const built = await BuildQueueService.buildContract(id);
                if (!built.success) return new ChainStatus(false, built.data);
            }

            // remove .cpp or .entry.cpp
            contract = contract.replace(/\.entry\.cpp/g, "").replace(/\.cpp/g, "");

            const newTestnetAccount = await this.createTestnetAccount();
            await new Promise(resolve => setTimeout(resolve, 1000));
            await this.addCodePermissionToAccount(newTestnetAccount);
            await new Promise(resolve => setTimeout(resolve, 1000));
            const result:any = await this.setContract(newTestnetAccount, id, contract);


            if(result === true){
                let abi = JSON.parse(fs.readFileSync(`tmp_projects/${id}/build/${contract}.abi`, 'utf8'))
                const details = {
                    account: newTestnetAccount,
                    actions: abi.actions.map((action:any) => {
                        return {
                            name: action.name,
                            params: abi.structs.find((struct:any) => struct.name === action.type).fields.map((field:any) => {
                                return {
                                    name: field.name,
                                    type: field.type
                                }
                            })
                        }
                    }),
                    tables: abi.tables.map((table:any) => ({
                       name:table.name
                    }))
                }
                return new ChainStatus(true, details);
            }

            return new ChainStatus(false, result);
        } catch (error) {
            console.error("error deploying project files", error);
            if(typeof error === "string") {
                return new ChainStatus(false, error);
            }
            if(!!error.message){
                return new ChainStatus(false, error.message);
            }
            return new ChainStatus(false, error);
        }
    }


    async interactWithContract(contract:string, actionData:any, senderAccount:string): Promise<any> {
        // REALLY hacky way to estimate possible RAM usage
        const estimatedRam = JSON.stringify(actionData.params).length + 1000;
        try {
            return await this.session.transact({
                actions: [...powerup(senderAccount),{
                    account: 'core.vaulta',
                    name: 'buyrambytes',
                    authorization: [{
                        actor: accountCreator,
                        permission: 'active',
                    }],
                    data: {
                        payer: accountCreator,
                        receiver: senderAccount,
                        bytes: estimatedRam,
                    },
                },{
                    account: contract,
                    name: actionData.action,
                    authorization: [{
                        actor: senderAccount,
                        permission: 'active',
                    }],
                    data: actionData.params,
                }]
            }).then(result => {
                return new ChainStatus(true, result);
            }).catch((error:any) => {
                console.error("error interacting with contract", error);
                return new ChainStatus(false, error.toString());
            });
        } catch (error) {
            console.error("error interacting with contract", error);
            if(typeof error === "string") {
                return new ChainStatus(false, error);
            }
            if(!!error.message){
                return new ChainStatus(false, error.message);
            }
            return new ChainStatus(false, error);
        }
    }

    async getTableData(contract:string, table:string, scope:string): Promise<any> {
        try {
            const result = await this.session.client.v1.chain.get_table_rows({
                json: true,
                code: contract,
                scope: scope,
                table: table,
                limit: 1000,
            });
            return new ChainStatus(true, result.rows);
        } catch (error) {
            console.error("error getting table data", error);
            return new ChainStatus(false, error);
        }
    }

}
