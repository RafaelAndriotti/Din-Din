import { lerToken } from '../auth/token.js';

const BEARER_REGEX = /^Bearer\s+(\S+)$/i;

// Exige "Authorization: Bearer <token>" e grava o dono da requisição em req.usuarioId (F01).
// Montado em routes/index.js antes dos routers de despesas e categorias.
export function autenticar(req, res, next) {
    const cabecalho = req.get('authorization') ?? '';
    const match = cabecalho.length <= 1024 ? BEARER_REGEX.exec(cabecalho.trim()) : null;
    const usuarioId = match ? lerToken(match[1]) : null;

    if (!usuarioId) {
        return res.status(401).set('WWW-Authenticate', 'Bearer').json({ message: 'Faça login para continuar.' });
    }

    req.usuarioId = usuarioId;
    next();
}
