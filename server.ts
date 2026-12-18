import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import apiRouter from './server/routes.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  app.use('/api', apiRouter);

  const isProd = process.env.NODE_ENV === 'production';

  app.get('/', (_req, res) => {
    res.redirect(302, '/CAPELLI/');
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/CAPELLI', express.static(distDir));
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CAPELLI server listening on http://0.0.0.0:${PORT}/CAPELLI/`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CAPELLI server:', err);
  process.exit(1);
});
