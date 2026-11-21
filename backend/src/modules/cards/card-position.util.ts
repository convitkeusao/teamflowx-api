export function insertCardAtPosition(cards: readonly { id: string }[], cardId: string, requestedPosition: number) {
  const order = cards.map(({ id }) => id);
  const position = Math.min(requestedPosition, order.length);
  order.splice(position, 0, cardId);
  return { order, position };
}
