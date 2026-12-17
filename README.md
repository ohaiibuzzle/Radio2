# Radio

Discord bot that joins one voice channel and loops every audio file in a folder.

1. `cp config.example.json config.json` and fill in the bot token, server ID and voice channel ID.
2. Put audio files in `music/`. They play in filename order, and the bot re-reads the folder after each track.
3. Run it with `npm ci && npm start` (needs Node 22.12+ and ffmpeg), or with Docker:

```sh
docker run -d --restart unless-stopped \
  -v ./config.json:/config/config.json:ro \
  -v ./music:/app/music:ro \
  ghcr.io/<owner>/<repo>:latest
```

The bot needs the Connect and Speak permissions in that channel.
