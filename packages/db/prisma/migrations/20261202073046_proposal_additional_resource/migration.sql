-- Additional GitHub resources an admin attaches to an on-chain proposal for retrospective delivery
-- review (did the team ship what the budget promised a year ago?). These are NOT on-chain links, so
-- they never feed the proposal score — they are shown separately as "Additional resource".
CREATE TABLE "proposal_additional_resource" (
    "id" UUID NOT NULL,
    "gov_action_id" TEXT NOT NULL,
    "repo_url" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Additional resource',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "analysis" JSONB,
    "error" TEXT,
    "added_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "analyzed_at" TIMESTAMPTZ(6),
    CONSTRAINT "proposal_additional_resource_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "proposal_additional_resource_gov_action_id_repo_url_key" ON "proposal_additional_resource"("gov_action_id", "repo_url");
CREATE INDEX "proposal_additional_resource_gov_action_id_created_at_idx" ON "proposal_additional_resource"("gov_action_id", "created_at" DESC);
