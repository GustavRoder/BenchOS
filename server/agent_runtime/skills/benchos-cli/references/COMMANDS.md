# BenchOS CLI Command Catalog

This file contains concrete command patterns for `benchos-cli`.

## Inspect Runtime Context
```bash
benchos-cli whoami
```

## Health Check
```bash
benchos-cli health
```

## Workspace Operations
```bash
benchos-cli workspace ls [path]
benchos-cli workspace read <path>
benchos-cli workspace write <path> --content "..."
benchos-cli workspace write <path> --stdin
benchos-cli workspace append <path> --content "..."
benchos-cli workspace append <path> --stdin
benchos-cli workspace mkdir <path>
```

## Memory Operations
```bash
benchos-cli memory ensure
benchos-cli memory remember --fact "..." [--section "..."]
benchos-cli memory note --note "..."
benchos-cli memory note --date YYYY-MM-DD --note "..."
benchos-cli memory show --longterm
benchos-cli memory show --date YYYY-MM-DD
```

## API Operations
```bash
benchos-cli api --method GET --path /api/agent/status
benchos-cli api --method POST --path /api/chat --body '{"messages":[...]}'
benchos-cli api --method GET --path /api/entries
benchos-cli api --method GET --path /api/entries --raw
```

## Search Operations
```bash
benchos-cli search entries --query "akt"
benchos-cli search entries --project "CryoEM" --tag purification
benchos-cli search registry --query "TIM" --kind Plasmid
benchos-cli search registry --query "TIM" --kind Plasmid --raw
```

`search entries` returns entry titles only by default. Use `api --raw` or a follow-up item fetch when full entry details are actually needed.

## Capability Packs
```bash
benchos-cli capabilities list
benchos-cli capabilities install --name node-basic
benchos-cli capabilities install --name bash-basic
benchos-cli capabilities install --name python-basic
```

## Sandboxed Script Execution
```bash
benchos-cli exec --capability node-basic --cwd . -- scripts/example.mjs
benchos-cli exec --capability bash-basic --cwd scripts -- run-checks.sh
benchos-cli exec --capability python-basic --cwd . -- -c 'print("hello from python")'
```

## Allowlisted Web Access
```bash
benchos-cli web allowlist
benchos-cli web fetch --url https://www.uniprot.org/uniprotkb/P05067/entry
```

## Multipart Uploads
```bash
benchos-cli api --method POST --path /api/registry/157/attachments --file .chat-context/TIM-TIPIN.dna
benchos-cli api --method POST --path /api/agent/files/upload --file docs/protocol.pdf --form path=docs/protocol.pdf
```

## Skill Management
```bash
benchos-cli skills list
benchos-cli skills create --name "my-protocol-helper" --description "Handles protocol normalization."
benchos-cli skills create --name "seq-cleanup" --path "sequence/cleanup" --stdin
benchos-cli skills request-share --name "my-protocol-helper" --path "my-protocol-helper" --note "Tested across 20 entries."
```
