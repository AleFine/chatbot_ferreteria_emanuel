import express, { Router } from 'express';
import {
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../../../shared/errors/index.js';
import { createSecretMatcher } from '../../../../shared/security/secret-matcher.js';
import { parseWebhookEvents } from '../domain/webhook-events.js';
import { canReceiveEvents } from '../messenger-settings.js';
import { isValidSignature, SIGNATURE_HEADER } from './webhook-signature.js';

const MAX_CHALLENGE_LENGTH = 256;

function notConfigured() {
  return new ServiceUnavailableError('Messenger no está configurado en el servidor', {
    code: 'MESSENGER_NOT_CONFIGURED',
  });
}

function invalidSignature(message) {
  return new ForbiddenError(message, { code: 'INVALID_SIGNATURE' });
}

function isChallenge(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_CHALLENGE_LENGTH;
}

/**
 * Webhook de Messenger.
 * GET: verificación de la suscripción; responde el hub.challenge si el token coincide.
 * POST: valida la firma del cuerpo crudo, responde 200 de inmediato y despacha los eventos.
 * Sin las variables de Meta necesarias responde 503 MESSENGER_NOT_CONFIGURED.
 */
export function createMessengerWebhookRouter({ settings, processEvent, dispatcher }) {
  const router = Router();
  const matchesVerifyToken = settings.verifyToken
    ? createSecretMatcher(settings.verifyToken)
    : null;
  const receivingEnabled = canReceiveEvents(settings);

  router.get('/', (req, res, next) => {
    if (!matchesVerifyToken) return next(notConfigured());

    const {
      'hub.mode': mode,
      'hub.verify_token': verifyToken,
      'hub.challenge': challenge,
    } = req.query;
    if (mode !== 'subscribe' || !isChallenge(challenge) || !matchesVerifyToken(verifyToken)) {
      return next(
        new ForbiddenError('La verificación del webhook no es válida', {
          code: 'WEBHOOK_VERIFICATION_FAILED',
        }),
      );
    }

    req.log.info('Webhook de Messenger verificado');
    res.status(200).type('text/plain').send(challenge);
  });

  router.post(
    '/',
    (req, res, next) => (receivingEnabled ? next() : next(notConfigured())),
    // Solo esta ruta conserva el cuerpo crudo: la firma se calcula sobre los bytes recibidos.
    express.raw({ type: 'application/json', limit: settings.webhookBodyLimitBytes }),
    (req, res, next) => {
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const signature = req.get(SIGNATURE_HEADER);
      if (!signature) return next(invalidSignature('Falta la cabecera X-Hub-Signature-256'));
      if (!isValidSignature(rawBody, signature, settings.appSecret)) {
        return next(invalidSignature('La firma X-Hub-Signature-256 no es válida'));
      }

      let body;
      try {
        body = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return next(
          new ValidationError('El cuerpo del webhook no es un JSON válido', {
            code: 'INVALID_JSON',
          }),
        );
      }
      if (body?.object !== 'page') {
        return next(new NotFoundError('El webhook no corresponde a una página de Facebook'));
      }

      const events = parseWebhookEvents(body);
      res.status(200).type('text/plain').send('EVENT_RECEIVED');
      req.log.debug({ events: events.length }, 'Webhook de Messenger recibido');

      for (const event of events) {
        dispatcher.dispatch(() => processEvent(event), { mid: event.mid, eventType: event.type });
      }
    },
  );

  return router;
}
