import { useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Os parâmetros da busca da URL e uma função que muda um deles sem perder mudanças seguidas. O router redesenha a
 * navegação depois (em transição), e o `setSearchParams` parte do endereço do último desenho: limpar o tipo e logo
 * escolher uma data partiriam do mesmo endereço antigo, e a segunda mudança desfaria a primeira.
 *
 * Por isso a função guarda os endereços que pediu e o router ainda não desenhou. Enquanto o endereço na tela for um
 * deles, a próxima mudança parte do último pedido. Endereço fora da cadeia (outra navegação) recomeça dele.
 *
 * Valor vazio tira o parâmetro. Várias chaves de uma vez (`{ month: '2026-11', from: '', to: '' }`) mudam numa só
 * navegação.
 */
export type SetSearchParam = {
  (key: string, value: string): void;
  (changes: Readonly<Record<string, string>>): void;
};

export function useSearchParam(): [URLSearchParams, SetSearchParam] {
  const [params, setParams] = useSearchParams();
  const requested = useRef<string[]>([]);
  const setParam = useCallback(
    (keyOrChanges: string | Readonly<Record<string, string>>, value = '') => {
      const shown = params.toString();
      const pending = requested.current;
      const at = pending.indexOf(shown);
      const base = at >= 0 ? (pending[pending.length - 1] ?? shown) : shown;
      const next = new URLSearchParams(base);
      const changes = typeof keyOrChanges === 'string' ? { [keyOrChanges]: value } : keyOrChanges;
      for (const [key, change] of Object.entries(changes)) {
        if (change) next.set(key, change);
        else next.delete(key);
      }
      requested.current = [...(at >= 0 ? pending.slice(at) : [shown]), next.toString()];
      setParams(next, { replace: true });
    },
    [params, setParams],
  );
  return [params, setParam];
}
