-- Preguntas que el asistente no pudo responder y quedan pendientes de atención.
CREATE TABLE pending_questions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id BIGINT UNSIGNED NOT NULL,
  conversation_id BIGINT UNSIGNED NULL,
  question TEXT NOT NULL,
  status ENUM('open', 'answered') NOT NULL DEFAULT 'open',
  answer TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  answered_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY idx_pending_questions_status_created (status, created_at),
  CONSTRAINT fk_pending_questions_customer FOREIGN KEY (customer_id)
    REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT fk_pending_questions_conversation FOREIGN KEY (conversation_id)
    REFERENCES conversations (id) ON DELETE SET NULL
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
