import express from 'express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import routes from './routes/index.js';
import { config } from './config.js';
import { tratarErros } from './middleware/erros.js';
import { limitar } from './middleware/limites.js';

// Build do React (npm run build). Se a pasta não existir (dev, testes), o static só passa adiante.
const FRONT = fileURLToPath(new URL('../../frontend/dist', import.meta.url));

// Cada chamada monta um app novo, com os contadores de rate limit zerados (os testes usam isso).
export function criarApp() {
    const app = express();
    app.disable('x-powered-by'); // não anuncia o framework em toda resposta
    app.set('trust proxy', config.TRUST_PROXY); // req.ip do usuário real atrás do proxy do Render
    app.use(helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                imgSrc: ["'self'", 'data:'],
                fontSrc: ["'self'", 'data:'],
                connectSrc: ["'self'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
                frameAncestors: ["'self'"]
            }
        }
    })); // F16: CSP alinhada ao build do Vite, HSTS, frame-ancestors etc.
    app.use(limitar({
        minutos: 1,
        maximo: 100,
        skip: (req) => req.path.startsWith('/assets/')
    })); // O4: teto geral por IP (sem descontar bundles estáticos em /assets/)
    // Antes das rotas: o site é público; só os dados exigem token. Em "/" entrega o index.html.
    app.use(express.static(FRONT));
    // Importação em lote de planilhas aceita até 256kb; demais rotas mantêm teto estrito de 16kb.
    app.use('/despesas/importar', express.json({ limit: '256kb' }));
    app.use(express.json({ limit: '16kb' }));

    routes(app);

    app.use(tratarErros); // O1 e O2: sempre por último
    return app;
}

export default criarApp();
