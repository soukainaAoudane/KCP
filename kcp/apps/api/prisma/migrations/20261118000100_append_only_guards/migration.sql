-- Audit immutability: history tables cannot be updated or deleted (ordinary users and the
-- application role cannot silently alter historical events). TRUNCATE (tests) is unaffected.
CREATE OR REPLACE FUNCTION kcp_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La table % est en ajout seul : % interdit', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ActivityLog_append_only" BEFORE UPDATE OR DELETE ON "ActivityLog"
  FOR EACH ROW EXECUTE FUNCTION kcp_block_mutation();
CREATE TRIGGER "HandoverItemEvent_append_only" BEFORE UPDATE OR DELETE ON "HandoverItemEvent"
  FOR EACH ROW EXECUTE FUNCTION kcp_block_mutation();
CREATE TRIGGER "Comment_append_only" BEFORE UPDATE OR DELETE ON "Comment"
  FOR EACH ROW EXECUTE FUNCTION kcp_block_mutation();
CREATE TRIGGER "KnowledgeEntryRevision_append_only" BEFORE UPDATE OR DELETE ON "KnowledgeEntryRevision"
  FOR EACH ROW EXECUTE FUNCTION kcp_block_mutation();
