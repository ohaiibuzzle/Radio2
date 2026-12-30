import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { Client, GatewayIntentBits } from 'discord.js';
import {
  AudioPlayerStatus, NoSubscriberBehavior, StreamType, VoiceConnectionStatus,
  createAudioPlayer, createAudioResource, entersState, joinVoiceChannel,
} from '@discordjs/voice';

const config = JSON.parse(readFileSync(process.env.CONFIG ?? 'config.json', 'utf8'));
for (const key of ['token', 'guildId', 'channelId']) {
  if (!config[key]) throw new Error(`config.json: missing "${key}"`);
}
const musicDir = config.musicDir ?? 'music';
const AUDIO = /\.(mp3|m4a|aac|flac|wav|ogg|opus|webm|mka|mp4)$/i;

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
let index = 0;
// Clamped to the voice channel's bitrate; 128k is already transparent for Opus music.
let bitrateKbps = 96;

// Re-read the folder every round so added/removed files are picked up without a restart.
function playNext() {
  const files = readdirSync(musicDir).filter((f) => AUDIO.test(f)).sort();
  if (files.length === 0) {
    console.error(`No audio files in ${musicDir}, retrying in 30s`);
    return setTimeout(playNext, 30_000);
  }
  const file = files[index++ % files.length];
  console.log(`Now playing: ${file}`);
  // ffmpeg encodes straight to Ogg/Opus so no JS opus encoder is needed.
  const ffmpeg = spawn('ffmpeg', [
    '-loglevel', 'error', '-i', join(musicDir, file),
    '-vn', '-ar', '48000', '-ac', '2', '-c:a', 'libopus', '-b:a', `${bitrateKbps}k`, '-f', 'ogg', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'inherit'] });
  player.play(createAudioResource(ffmpeg.stdout, { inputType: StreamType.OggOpus }));
}

player.on(AudioPlayerStatus.Idle, playNext);
player.on('error', (err) => console.error('Player error:', err.message));

async function connect(guild) {
  const channel = guild.channels.cache.get(config.channelId)
    ?? await guild.channels.fetch(config.channelId).catch(() => null);
  if (channel?.bitrate) bitrateKbps = Math.max(8, Math.min(128, Math.floor(channel.bitrate / 1000)));
  const connection = joinVoiceChannel({
    guildId: guild.id,
    channelId: config.channelId,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
  });
  connection.subscribe(player);
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      // Moved between channels / brief network blip: discord.js recovers on its own.
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      connection.destroy();
      setTimeout(() => connect(guild), 5_000);
    }
  });
}

const healthPort = Number(process.env.PORT ?? 8080);
createServer((req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end();
  const ready = client.isReady();
  res.writeHead(ready ? 200 : 503, { 'content-type': 'text/plain' }).end(ready ? 'ok' : 'not ready');
}).listen(healthPort, () => console.log(`Healthcheck on :${healthPort}/health`));

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  const guild = await client.guilds.fetch(config.guildId);
  await connect(guild);
  playNext();
});

client.login(config.token);
