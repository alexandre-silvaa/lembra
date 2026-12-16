import { describe, expect, it } from 'vitest';
import { urlBase64ToUint8Array } from './vapid';

describe('urlBase64ToUint8Array', () => {
  it('converte base64url (com - e _, sem padding) nos bytes certos', () => {
    // bytes 0xfb 0xff 0xfe em base64url = "-__-"
    expect(Array.from(urlBase64ToUint8Array('-__-'))).toEqual([0xfb, 0xff, 0xfe]);
  });
  it('aceita texto sem padding e devolve o tamanho certo', () => {
    expect(urlBase64ToUint8Array('AQID').length).toBe(3); // 1, 2, 3
    expect(Array.from(urlBase64ToUint8Array('AQI'))).toEqual([1, 2]);
  });
});
