import PG from 'pg';
import { config } from '../config.js';

const { Pool } = PG;

// A API conecta com a role da aplicação (APP_DB_USER), sem superusuário, e não com o admin do contêiner (F04).
const pool = new Pool({
    host: config.POSTGRES_HOST,
    port: config.POSTGRES_PORT,
    user: config.APP_DB_USER,
    password: config.APP_DB_PASSWORD,
    database: config.POSTGRES_DB,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    // Com TLS, confere o certificado do servidor (não aceita qualquer um).
    ssl: config.POSTGRES_SSL ? { rejectUnauthorized: true } : false
});

pool.on('error', (err) => {
    console.error('Erro inesperado em conexão ociosa do PostgreSQL:', err);
});

export default pool;
