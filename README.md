# EOS Web IDE API

This is the API for the [Web IDE UI](https://github.com/eosnetworkfoundation/web-ide-ui)

## Prerequisites

You must have [CDT](https://github.com/AntelopeIO/cdt) installed on the machine this API is running on, as well as `node`. 

Must also have `wabt` installed. On Ubuntu, you can install it with:
```
sudo apt install wabt
```

## Build sandbox

The API starts `cdt-cpp` and `zip` inside [bubblewrap](https://github.com/containers/bubblewrap). Each program sees `/usr`, `/bin`, `/lib` and `/lib64` read only, and the folder of the one project that it works on. It has no network, and it does not see the `.env` file or another project.

Install bubblewrap on the machine this API is running on:
```
sudo apt install bubblewrap
```

The user that runs the API must be able to create a user namespace. This command prints `ok` when that works:
```
bwrap --unshare-all --unshare-user --ro-bind / / --proc /proc echo ok
```

If `cdt-cpp` or `zip` is not under `/usr`, add its folder to `SANDBOX_EXTRA_PATHS` in `.env`, with a `:` between two folders. A person who sends a build can read the files in these folders and under `/usr`, so keep secrets out of them.

On a machine without bubblewrap, set `SANDBOX=off` in `.env`. The compiler can then read every file that the API can read, so use this setting only on a machine that nobody else can reach.

## Run me

Steps to run this project locally:
- Clone this repo
- Copy the `.env.example` file to `.env`

```bash
yarn
yarn dev
```



