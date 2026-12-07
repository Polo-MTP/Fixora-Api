import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestError } from '../../errors/app-error.ts';
import {
  DEVICE_NAME_MAX,
  clip,
  describeDevice,
  parseDeviceName,
  parseSessionId,
} from '../../utils/session-device.ts';

describe('sesiones activas (API-83)', () => {
  describe('describeDevice', () => {
    it('usa el nombre que manda la app', () => {
      assert.deepEqual(describeDevice('Samsung SM-A515F', 'okhttp/4.12.0'), {
        device: 'Samsung SM-A515F',
        platform: 'android',
      });
    });

    it('reconoce la app aunque no mande el nombre', () => {
      assert.deepEqual(describeDevice(null, 'okhttp/4.12.0'), {
        device: 'App de Fixora en Android',
        platform: 'android',
      });
    });

    it('arma el navegador y el sistema para el portal web', () => {
      const chromeWindows =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
      assert.deepEqual(describeDevice(null, chromeWindows), {
        device: 'Chrome en Windows',
        platform: 'web',
      });
      const edge = `${chromeWindows} Edg/131.0`;
      assert.equal(describeDevice(null, edge).device, 'Edge en Windows');
      const firefoxLinux = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
      assert.equal(describeDevice(null, firefoxLinux).device, 'Firefox en Linux');
      const safariIphone =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
      assert.equal(describeDevice(null, safariIphone).device, 'Safari en iOS');
    });

    it('sin datos dice dispositivo desconocido', () => {
      assert.deepEqual(describeDevice(null, null), {
        device: 'Dispositivo desconocido',
        platform: 'desconocido',
      });
      assert.equal(describeDevice(null, 'curl/8.5.0').platform, 'desconocido');
    });
  });

  describe('parseDeviceName', () => {
    it('es opcional y limpia espacios y caracteres de control', () => {
      assert.equal(parseDeviceName(undefined), null);
      assert.equal(parseDeviceName('   '), null);
      assert.equal(parseDeviceName('  Moto\n g84  '), 'Moto g84');
    });

    it('rechaza lo que no es texto o es muy largo', () => {
      assert.throws(() => parseDeviceName(123), BadRequestError);
      assert.throws(() => parseDeviceName('x'.repeat(DEVICE_NAME_MAX + 1)), BadRequestError);
    });
  });

  it('parseSessionId acepta solo UUID', () => {
    const id = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
    assert.equal(parseSessionId(id.toUpperCase()), id);
    assert.throws(() => parseSessionId('15'), BadRequestError);
    assert.throws(() => parseSessionId(undefined), BadRequestError);
  });

  it('clip recorta al largo de la columna', () => {
    assert.equal(clip('  abcdef ', 3), 'abc');
    assert.equal(clip('', 3), null);
    assert.equal(clip(undefined, 3), null);
  });
});
