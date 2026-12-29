# Yomu local translation with VoxNexus

This optional connector translates a single English or Traditional Chinese expression into Japanese on your computer. The dictionary works without it. No model, command-line runtime or account credentials are bundled.

## Set up

1. Install Python 3.10 or newer. Get the trusted [VoxNexus CLI](https://github.com/VoxNexusAI/voxnexus-mt.cpp/releases), verify the release checksums and keep its libraries with it. Version 0.1.3 provides a Linux x64 build. On Windows this connector needs a compatible native CLI executable.
2. Request access to the [official Q4_0 GGUF](https://huggingface.co/voxnexusai/VoxNexus-MT-0.6B-GGUF). Review the VoxNexus MT Community License and Gemma Terms, including any registration requirements. If authorized, download `VoxNexus-MT-0.6B-Q4_0.gguf`. The connector requires 362,850,848 bytes and SHA-256 `8e5bb02399d158d5d4ddf0f9a705115b60d8c2af4f301de43d2bcea7e2b9cd97`.
3. Use Yomu on a trusted HTTP or HTTPS origin, in the extension reader, or in the desktop app. A local file has an opaque origin and cannot use this connector. In Yomu settings, choose **VoxNexus MT → Set up**. Copy the origin shown there without a trailing slash. The desktop origin is `https://yomu.local`.
4. Open a terminal at the folder containing `tools`. Replace the file paths and origin in this example and keep the command running.

```sh
python3 tools/voxnexus.py --cli "/path/to/bin/voxnexus-mt-cli" --model "/path/to/VoxNexus-MT-0.6B-Q4_0.gguf" --origin http://localhost:3000
```

5. Click **Use local connector**. If your browser asks for local network access, approve it only for your trusted Yomu origin. Use the translation action on a phrase. Stop the connector with Ctrl+C.

## Privacy and troubleshooting

Only one exact browser origin is accepted. A local program can supply its own HTTP headers, so run this on a trusted computer. Keep the model and CLI files in a folder you control. The connector binds to 127.0.0.1 on port 17439, launches the CLI with the phrase on standard input, and records no requests. It makes no outbound connections and has no cloud fallback.

Use one line of up to 100 characters. The CLI starts once per request. A second simultaneous request is refused and a run exceeding 60 seconds is stopped. For errors, check the exact origin, browser permissions, file paths and CLI libraries. If you change the model file, restart the connector to verify it again.

Developers can run `python3 -B tools/test_voxnexus.py -v` in the source checkout. The HTTP tests use a synthetic CLI on a loopback socket on POSIX. They check the protocol without downloading the model or evaluating translation quality.
