use crate::messages::prelude::*;

#[derive(Debug, Clone, Default, ExtractField)]
pub struct BroadcastMessageHandler {
	event: EventMessageHandler,
	listeners: HashMap<EventMessage, Vec<Message>>,
}

#[message_handler_data]
impl MessageHandler<BroadcastMessage, ()> for BroadcastMessageHandler {
	fn process_message(&mut self, message: BroadcastMessage, responses: &mut VecDeque<Message>, _: ()) {
		match message {
			// Sub-messages
			BroadcastMessage::TriggerEvent(message) => self.event.process_message(message, responses, EventMessageContext { listeners: &mut self.listeners }),

			// Messages
			BroadcastMessage::SubscribeEvent { on, send } => {
				// Skip an existing listener, since some are subscribed again on every document switch
				let listeners = self.listeners.entry(on).or_default();
				if !listeners.contains(&send) {
					listeners.push(*send);
				}
			}
			BroadcastMessage::UnsubscribeEvent { on, send } => self.listeners.entry(on).or_default().retain(|msg| *msg != *send),
		}
	}

	fn actions(&self) -> ActionList {
		actions!(EventMessageDiscriminant;)
	}
}

impl BroadcastMessageHandler {
	/// Keep frame cadence for active tools, snapping, caret and graph animation.
	#[cfg(feature = "northstar")]
	pub(crate) fn has_frame_work(&self) -> bool {
		use crate::messages::portfolio::{history::HistoryMessage, sync::SyncMessage};

		// These two listeners stay subscribed even with their panels closed.
		// They still run on the idle timer and on every active frame.
		self.listeners.get(&EventMessage::AnimationFrame).is_some_and(|messages| {
			messages
				.iter()
				.any(|message| !matches!(message, Message::Portfolio(PortfolioMessage::History(HistoryMessage::Tick) | PortfolioMessage::Sync(SyncMessage::Poll))))
		})
	}

	#[cfg(test)]
	pub fn listener_count(&self) -> usize {
		self.listeners.values().map(Vec::len).sum()
	}
}

#[cfg(all(test, feature = "northstar"))]
#[test]
fn idle_polling_does_not_hide_an_active_frame_listener() {
	use crate::messages::portfolio::{history::HistoryMessage, sync::SyncMessage};
	let mut handler = BroadcastMessageHandler::default();
	handler.listeners.insert(EventMessage::AnimationFrame, vec![HistoryMessage::Tick.into(), SyncMessage::Poll.into()]);
	assert!(!handler.has_frame_work());
	handler.listeners.get_mut(&EventMessage::AnimationFrame).unwrap().push(ToolMessage::SnappingTick.into());
	assert!(handler.has_frame_work());
}
