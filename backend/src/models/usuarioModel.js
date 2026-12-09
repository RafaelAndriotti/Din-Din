import pool from '../db/db.js';

// Camada Model de usuários (M do MVC).
// Encapsula todo o acesso SQL à tabela "usuarios", sem acoplamento com req/res.
class UsuarioModel {
    static async criar({ email, senhaHash }) {
        const { rows } = await pool.query(
            `INSERT INTO usuarios (email, senha_hash) VALUES ($1, $2)
            ON CONFLICT (email) DO NOTHING
            RETURNING id, email`,
            [email, senhaHash]
        );
        return rows[0] ?? null;
    }

    static async buscarPorEmail(email) {
        const { rows } = await pool.query(
            `SELECT id, email, senha_hash FROM usuarios WHERE email = $1`,
            [email]
        );
        return rows[0] ?? null;
    }
}

export default UsuarioModel;
