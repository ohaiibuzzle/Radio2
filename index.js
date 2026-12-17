import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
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
    '-vn', '-ar', '48000', '-ac', '2', '-c:a', 'libopus', '-b:a', '128k', '-f', 'ogg', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'inherit'] });
  player.play(createAudioResource(ffmpeg.stdout, { inputType: StreamType.OggOpus }));
}

player.on(AudioPlayerStatus.Idle, playNext);
player.on('error', (err) => console.error('Player error:', err.message));

function connect(guild) {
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

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  const guild = await client.guilds.fetch(config.guildId);
  connect(guild);
  playNext();
});

client.login(config.token);
