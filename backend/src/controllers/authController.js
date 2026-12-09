import { randomUUID } from 'node:crypto';
import UsuarioModel from '../models/usuarioModel.js';
import { conferirSenha, gerarHash } from '../auth/senha.js';
import { emitirToken } from '../auth/token.js';

// Hash de uma senha aleatória, calculado uma vez na primeira necessidade.
// Garante tempo equivalente entre "e-mail inexistente" e "senha errada" (anti-enumeração).
let hashFalso;
const hashSemConta = () => (hashFalso ??= gerarHash(randomUUID()));

// Camada Controller de autenticação (C do MVC): apenas orquestração HTTP.
class AuthController {
    static async registrar(req, res) {
        const { email, senha } = req.validacao.body;
        const senhaHash = await gerarHash(senha);
        const usuario = await UsuarioModel.criar({ email, senhaHash });

        if (!usuario) {
            return res.status(409).json({ message: 'Já existe uma conta com esse e-mail.' });
        }

        return res.status(201).json({ token: emitirToken(usuario.id), usuario });
    }

    static async entrar(req, res) {
        const { email, senha } = req.validacao.body;
        const usuario = await UsuarioModel.buscarPorEmail(email);
        const senhaConfere = await conferirSenha(senha, usuario?.senha_hash ?? await hashSemConta());

        if (!usuario || !senhaConfere) {
            return res.status(401).json({ message: 'E-mail ou senha incorretos.' });
        }

        return res.status(200).json({
            token: emitirToken(usuario.id),
            usuario: { id: usuario.id, email: usuario.email }
        });
    }
}

export default AuthController;
