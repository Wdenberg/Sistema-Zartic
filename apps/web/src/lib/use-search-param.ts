import { useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Os parâmetros da busca da URL e uma função que muda um deles sem perder mudanças seguidas. O router redesenha a
 * navegação depois (em transição), e o `setSearchParams` parte do endereço do último desenho: limpar o tipo e logo
 * escolher uma data partiriam do mesmo endereço antigo, e a segunda mudança desfaria a primeira.
 *
 * Por isso a função guarda os endereços que pediu e o router ainda não desenhou. Enquanto o endereço na tela for um
 * deles, a próxima mudança parte do último pedido. Endereço fora da cadeia (outra navegação) recomeça dele.
 */
export function useSearchParam(): [URLSearchParams, (key: string, value: string) => void] {
  const [params, setParams] = useSearchParams();
  const requested = useRef<string[]>([]);
  const setParam = useCallback(
    (key: string, value: string) => {
      const shown = params.toString();
      const pending = requested.current;
      const at = pending.indexOf(shown);
      const base = at >= 0 ? (pending[pending.length - 1] ?? shown) : shown;
      const next = new URLSearchParams(base);
      if (value) next.set(key, value);
      else next.delete(key);
      requested.current = [...(at >= 0 ? pending.slice(at) : [shown]), next.toString()];
      setParams(next, { replace: true });
    },
    [params, setParams],
  );
  return [params, setParam];
}
