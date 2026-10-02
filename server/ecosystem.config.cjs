// pm2 config: pm2 start ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'pushtowatch',
      cwd: __dirname,
      script: 'src/index.js',
      node_args: '--env-file=.env',
      // Rooms live in process memory: exactly one process, never cluster mode.
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      restart_delay: 2000,
      max_memory_restart: '300M',
      time: true, // timestamps in pm2 logs
    },
  ],
};
