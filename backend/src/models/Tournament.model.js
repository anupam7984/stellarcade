/**
 * Base model for Tournaments.
 */
const db = require('../config/database');
const logger = require('../utils/logger');

const TournamentModel = {
  /**
   * Lists a bounded tournament page, most recently created first.
   *
   * @param {{limit: number, cursor?: {createdAt: string, id: number}}} options
   * @returns {Promise<Array<{id: number, gameType: string, status: string, prizePool: string, createdAt: Date|string}>>}
   */
  async listAll({ limit = 20, cursor } = {}) {
    try {
      const query = db('tournaments').select(
        'id',
        'game_type as gameType',
        'status',
        'prize_pool as prizePool',
        db.raw('CAST(?? AS TEXT) as ??', ['created_at', 'createdAt'])
      );

      if (cursor) {
        query.andWhere(function applyCursor() {
          this.where('created_at', '<', cursor.createdAt).orWhere(function applyIdTieBreak() {
            this.where('created_at', '=', cursor.createdAt).andWhere('id', '<', cursor.id);
          });
        });
      }

      return await query
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1);
    } catch (error) {
      logger.error('Error in TournamentModel.listAll:', error);
      throw error;
    }
  },
};

module.exports = TournamentModel;
