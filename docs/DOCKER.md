# Docker And Agent Runtime

Docker is optional. The core notebook, registry, storage, calendar, and sequence tools run without Docker.

The agent sandbox uses one persistent container per BenchOS user. Build the runtime image:

```sh
cd server
npm run agent:build-image
```

Set:

```sh
LABBOOK_CHAT_BACKEND=pi-agent
OPENAI_API_KEY=<openai-api-key>
BENCHOS_AGENT_IMAGE=labbook-agent-runtime:latest
BENCHOS_AGENT_DATA_DIR=./data/agents
BENCHOS_AGENT_LABBOOK_API_BASE_URL=http://host.docker.internal:4000
```

On Linux, `host.docker.internal` may need explicit Docker host gateway configuration. If BenchOS itself runs in a container, the server must be able to create/manage agent containers or the agent feature should remain disabled.
  