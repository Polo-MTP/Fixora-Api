import 'dotenv/config';

import { createServer } from 'node:http';

import { ENV } from './config/env.ts';
import { createApp } from './create-app.ts';
import { connectRedis } from './config/redis.ts';
import { setupDomainEventObservers } from './events/index.ts';
import { attachWebSocketServer } from './realtime/websocket.server.ts';
import { serviceRequestExpirationService } from './services/service-request-expiration.service.ts';
import { debtReminderService } from './services/debt-reminder.service.ts';
import { appointmentReminderService } from './services/appointment-reminder.service.ts';
import { fieldCipher } from './utils/field-encryption.ts';
import { encryptLegacyFiscalIds } from './services/fiscal-id.service.ts';

// Inicializar observadores del patrón Observer (Módulos 1 y 5)
setupDomainEventObservers();

const app = createApp();

const port = ENV.PORT;
const httpServer = createServer(app);
attachWebSocketServer(httpServer);

async function startServer() {
  try {
    // API-57: sin la llave de cifrado en producción, la API no arranca.
    fieldCipher();
    connectRedis();
    void serviceRequestExpirationService.start().catch((error) => {
      console.error('No se pudo iniciar el worker de expiración:', error);
    });
    debtReminderService.start();
    appointmentReminderService.start();
    void encryptLegacyFiscalIds()
      .then((done) => {
        if (done.suppliers || done.business) {
          console.log(
            `[Cifrado] RFC cifrados: ${done.suppliers}; identificaciones fiscales: ${done.business}.`,
          );
        }
      })
      .catch((error) =>
        console.error('[Cifrado] No se pudieron cifrar los datos fiscales:', error),
      );

    httpServer.listen(port, () => {
      console.log(`Fixora API corriendo en http://localhost:${port} [${ENV.NODE_ENV}]`);
      console.log(`Documentación: http://localhost:${port}/api/docs`);
      console.log(`WebSocket: ws://localhost:${port}/ws`);

      if (ENV.NODE_ENV !== 'production') {
        console.log(`Usuarios de prueba: http://localhost:${port}/api/dev/users`);
      }
    });
  } catch (error) {
    console.error('Error al inicializar Fixora API:', error);
    process.exitCode = 1;
  }
}

startServer();

export default app;
