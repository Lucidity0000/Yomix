# Optional provider checks

Run from the repository root with Node 24, project dependencies, Chromium and a current production build of `artifacts/Yomu.html`. Set `CHROMIUM_PATH` if needed. The test serves this file directly through Playwright at `http://localhost:3000`. No reader server is needed.

```sh
node test/provider.mjs
node test/provider.mjs --fixture
```

The first command skips without starting a browser or making requests, even when provider variables are set. The fixture command ignores those variables. It uses an ephemeral loopback HTTP server for the local Chat Completions protocol and simulated offline replies for cloud and VoxNexus. One deliberately incorrect Chinese result tests dictionary rejection.

## Live checks

Choose only the services you are authorized to test. Each selected service receives two wording checks, one for “made it in time” and one for “趕上了”. Chat providers receive the short fixture sentences and translation instructions. The connector receives just the source fragment and language. Allow browser requests from exactly `http://localhost:3000`. Chat endpoints must support CORS preflight, JSON POST and the Authorization header when using a key.

| Command | Required configuration |
| --- | --- |
| `node test/provider.mjs --local` | Set `YOMU_LOCAL_URL` to a loopback Chat Completions API base such as `http://127.0.0.1:8080/v1` and `YOMU_LOCAL_MODEL` to the server’s model name. `YOMU_LOCAL_KEY` is optional. |
| `node test/provider.mjs --vox` | Start the authorized [VoxNexus connector](../tools/VoxNexus.md) on 127.0.0.1 port 17439 with `--origin http://localhost:3000`. |
| `node test/provider.mjs --cloud --allow-cost` | Set `YOMU_CLOUD_URL` to an HTTPS API base, `YOMU_CLOUD_MODEL` to the model name and `YOMU_CLOUD_KEY` to a restricted, short-lived session key. Both flags authorize the in-app sharing consent and two potentially billable calls. |

Use the base URL before `/chat/completions`. Supply keys through a trusted environment or secret manager. Keep them out of URLs, command arguments and logs. The script disables service workers, grants the temporary reader origin local-network access only in local or VoxNexus tests, limits requests to the chosen endpoint, and checks that connection details disappear after reload. It does not print credentials or raw replies.

A live pass means the production reader connected, sent the two intended requests and received usable responses. “Unverified” means the dictionary could not confirm the returned form. The check cannot establish translation quality. A fixture pass verifies the browser workflow and protocol only. A missing or unavailable explicitly selected provider fails the run.
