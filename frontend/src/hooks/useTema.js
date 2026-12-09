import { useCallback, useEffect, useState } from 'react';

// Mesma chave usada pelo script em index.html, que aplica o tema antes do
// primeiro desenho da página (evita piscar o modo claro ao abrir à noite).
const CHAVE = 'din-din-tema';
const consulta = '(prefers-color-scheme: dark)';

function lerSalvo() {
  try {
    const valor = localStorage.getItem(CHAVE);
    return valor === 'dark' || valor === 'light' ? valor : null;
  } catch {
    return null;
  }
}

function doSistema() {
  return window.matchMedia?.(consulta).matches ? 'dark' : 'light';
}

export default function useTema() {
  const [salvo, setSalvo] = useState(lerSalvo);
  const [sistema, setSistema] = useState(doSistema);
  const tema = salvo ?? sistema;

  useEffect(() => {
    const mq = window.matchMedia?.(consulta);
    if (!mq) return undefined;
    const aoMudar = (e) => setSistema(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', aoMudar);
    return () => mq.removeEventListener('change', aoMudar);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = tema;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', tema === 'dark' ? '#131518' : '#F4F3EF');
  }, [tema]);

  const alternar = useCallback(() => {
    const proximo = tema === 'dark' ? 'light' : 'dark';
    setSalvo(proximo);
    try {
      localStorage.setItem(CHAVE, proximo);
    } catch {
      // Sem armazenamento (aba anônima, bloqueio): vale só para esta visita.
    }
  }, [tema]);

  return { tema, alternar };
}
