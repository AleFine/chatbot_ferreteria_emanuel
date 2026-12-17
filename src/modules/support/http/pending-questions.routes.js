import { Router } from 'express';
import { enumQuery, paginated, paginationQuerySchema } from '../../../shared/http/validation.js';
import { PENDING_QUESTION_STATUSES } from '../domain/pending-question.js';

const listQuerySchema = paginationQuerySchema.extend({
  status: enumQuery(PENDING_QUESTION_STATUSES).optional(),
});

function toPendingQuestionResponse(question) {
  return {
    id: question.id,
    status: question.status,
    question: question.question,
    answer: question.answer,
    customerId: question.customerId,
    conversationId: question.conversationId,
    createdAt: question.createdAt,
    answeredAt: question.answeredAt,
  };
}

// GET / con filtro status, paginado de la pregunta más antigua a la más reciente.
export function createPendingQuestionsRouter({ pendingQuestions }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const { status, limit, offset } = listQuerySchema.parse(req.query);
    const page = await pendingQuestions.list({ status, limit, offset });
    res.json(
      paginated(page.pendingQuestions.map(toPendingQuestionResponse), {
        limit,
        offset,
        total: page.total,
      }),
    );
  });

  return router;
}
