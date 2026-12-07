import './utils/bigint-serializer.ts';
import 'dotenv/config';

import express, { type Request, type Response } from 'express';
import cors from 'cors';

import { ENV } from './config/env.ts';
import { requestLogger } from './middlewares/logger.middleware.ts';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.ts';

import { apiRouter } from './routes/index.ts';
import authRoutes from './routes/auth.routes.ts';
import testAuthRoutes from './routes/auth.test.routes.ts';
import devTripRoutes from './routes/dev-trip.routes.ts';

import categoriesRoutes from './routes/categories.routes.ts';
import accountRoutes from './routes/account.routes.ts';
import passwordRecoveryRoutes from './routes/password-recovery.routes.ts';
import adminStaffRoutes from './routes/admin-staff.routes.ts';
import branchRoutes from './routes/branch.routes.ts';
import portfolioRoutes from './routes/portfolio.routes.ts';
import supplierDocumentRoutes from './routes/supplier-document.routes.ts';
import employeeRoutes from './routes/employee.routes.ts';
import technicianRoutes from './routes/technician.routes.ts';
import agendaRoutes from './routes/agenda.routes.ts';
import providerStatsRoutes from './routes/provider-stats.routes.ts';
import providerIncomeRoutes from './routes/provider-income.routes.ts';
import searchRoutes from './routes/search.routes.ts';
import branchEmployeeRoutes from './routes/branch-employee.routes.ts';
import serviceRequestRoutes from './routes/service-request-status.routes.ts';
import reportChatRoutes from './routes/report-chat.routes.ts';
import reportRoutes from './routes/report.routes.ts';

import { swaggerUi, openApiDocument } from './config/swagger.ts';
import { apiRateLimit } from './middlewares/rate-limit.middleware.ts';
import {
  parseCorsOrigins,
  parseTrustProxy,
  securityHeaders,
} from './middlewares/security.middleware.ts';

/**
 * Construye la aplicación Express (middlewares, rutas y manejadores de error) sin abrir el
 * puerto ni arrancar workers. app.ts la usa para correr la API; las pruebas de integración la
 * usan para ejercitar exactamente la misma configuración por HTTP.
 */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');

  // API-43: detrás del proxy del servidor, la IP real del cliente para el límite de peticiones.
  const isProduction = ENV.NODE_ENV === 'production';
  const trustProxy = parseTrustProxy(ENV.TRUST_PROXY);
  app.set('trust proxy', trustProxy);
  if (isProduction && trustProxy === false) {
    console.warn(
      '[Seguridad] Falta TRUST_PROXY: detrás de un proxy todos los clientes compartirán el límite de peticiones.',
    );
  }

  // Middlewares globales
  app.use(securityHeaders(isProduction));
  app.use(cors({ origin: parseCorsOrigins(ENV.CORS_ORIGIN, isProduction) }));
  app.use(express.json({ limit: '20kb' }));
  app.use(requestLogger);
  app.use('/api', apiRateLimit);

  // Ruta base
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      name: 'Fixora API',
      version: '1.0.0',
      documentation: '/api/docs',
      status: 'online',
    });
  });

  // Estado de la API
  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'Fixora-Api',
    });
  });

  // Documentación Swagger; en producción solo con API_DOCS=true (API-43).
  if (!isProduction || ENV.API_DOCS) {
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));
  }

  // Rutas generales
  app.use('/api', apiRouter);

  // Autenticación
  app.use('/api/auth', authRoutes);

  //Recuperacion de contrasena
  app.use('/api/auth', passwordRecoveryRoutes);

  //Categorias
  app.use('/api/categories', categoriesRoutes);

  // Mi cuenta (datos personales, contraseña y direcciones del usuario que inició sesión)
  app.use('/api/me', accountRoutes);

  // Sucursales, portafolio, categorías y certificados (API-20)
  app.use('/api/branches', branchRoutes);
  app.use('/api/portfolio', portfolioRoutes);
  app.use('/api/supplier-documents', supplierDocumentRoutes);
  app.use('/api/employees', employeeRoutes);
  app.use('/api/technicians', technicianRoutes);

  // Agenda del proveedor: citas y bloqueos de horario (API-45)
  app.use('/api/agenda', agendaRoutes);

  // Estadísticas del proveedor por periodo y sucursal (API-44)
  app.use('/api/stats', providerStatsRoutes);

  // Ingresos del proveedor por servicio (API-46)
  app.use('/api/income', providerIncomeRoutes);

  // Búsqueda de proveedores por radio, categoría y filtros (API-23)
  app.use('/api/search', searchRoutes);

  //Dar de alta a administrador o Soporte
  app.use('/api/admin', adminStaffRoutes);

  // Solicitudes de servicio (API-26 y API-27)
  app.use('/api/service-requests', serviceRequestRoutes);

  // Lectura del chat por parte de Soporte, desde un reporte (API-35)
  app.use('/api/reports', reportChatRoutes);

  // Reportes, garantías y reclamaciones con evidencia y bitácora (API-40)
  app.use('/api/reports', reportRoutes);

  // Empleados, agenda disponible y sucursales (API-19 y API-27)
  app.use('/api/branches', branchEmployeeRoutes);

  // Rutas de pruebas, únicamente fuera de producción
  if (ENV.NODE_ENV !== 'production') {
    app.use('/api/dev', testAuthRoutes);
    // API-73: mover al técnico por la ruta sin manejar, para probar el seguimiento.
    app.use('/api/dev', devTripRoutes);
  }

  // Manejadores globales
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
