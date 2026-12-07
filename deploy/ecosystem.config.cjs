module.exports = {
  apps: [
    {
      name: "restaurantos",
      cwd: "/var/www/restaurantos",
      script: "server.js",
      args: "--production",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "1G",
      time: true,
      kill_timeout: 15000,
      env: { NODE_ENV: "production", HOST: "127.0.0.1", PORT: 3000 },
    },
  ],
};
