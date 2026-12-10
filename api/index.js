// Vercel entry point: every request (pages and /api/*) goes to the same Wingwise server.
import { server } from '../server.js';

export default function handler(req, res) {
  server.emit('request', req, res);
}
