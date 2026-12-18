import { createCheckAvailabilityTool } from './check-availability.tool.js';
import { createCreateOrderTool } from './create-order.tool.js';
import { createListCatalogTool } from './list-catalog.tool.js';
import { createRegisterPendingQuestionTool } from './register-pending-question.tool.js';
import { createSearchKnowledgeBaseTool } from './search-knowledge-base.tool.js';
import { createSearchProductsTool } from './search-products.tool.js';
import { createToolRegistry } from './tool-registry.js';

// Herramientas disponibles para el asistente, en un orden estable para el caché de prefijo.
export function createAssistantToolRegistry({
  searchKnowledgeBase,
  searchProducts,
  listCatalog,
  checkAvailability,
  createOrder,
  pendingQuestionRepository,
}) {
  return createToolRegistry([
    createSearchKnowledgeBaseTool({ searchKnowledgeBase }),
    createSearchProductsTool({ searchProducts }),
    createListCatalogTool({ listCatalog }),
    createCheckAvailabilityTool({ checkAvailability }),
    createCreateOrderTool({ createOrder }),
    createRegisterPendingQuestionTool({ pendingQuestionRepository }),
  ]);
}
