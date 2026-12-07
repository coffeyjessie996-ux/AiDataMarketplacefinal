-- AgentExchange seller lifecycle records are accessed only through the authenticated API server.
REVOKE ALL PRIVILEGES ON TABLE
  "AgentExchangeApplication",
  "AgentExchangeContract",
  "AgentExchangeEvent"
FROM anon, authenticated, PUBLIC;
