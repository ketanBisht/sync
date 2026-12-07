import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  EmptyState,
  Radius,
  ScreenHeader,
  Spacing,
  StatusPill,
  Typography,
  formatRelativeTime,
  useChatMessages,
  useMeshStatus,
  useTheme,
} from '@/ui';
import { bleService } from '@/services/bleService';

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export default function ChatScreen() {
  const theme = useTheme();
  const mesh = useMeshStatus();
  const { messages, loading, refresh } = useChatMessages();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    const localDevice = bleService.getLocalDevice();
    if (!localDevice) return;

    setSending(true);
    setDraft('');
    try {
      await bleService.broadcastSyncPayload(
        {
          type: 'CHAT_MESSAGE',
          chatId: makeUuid(),
          senderName: localDevice.deviceName || 'Friend',
          text,
          createdAt: new Date().toISOString(),
        },
        'normal'
      );
      await refresh();
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.flex, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.headerPad}>
          <ScreenHeader
            title="Chat"
            subtitle="Message anyone nearby without internet"
            rightSlot={<StatusPill label={mesh.label} tone={mesh.tone} />}
          />
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.messagesContent}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}>
          {loading ? (
            <ActivityIndicator size="small" color={theme.primary} />
          ) : messages.length === 0 ? (
            <EmptyState
              icon="chatbubbles-outline"
              title="No messages yet"
              description="Say hello or check in with people nearby. Messages work completely offline."
            />
          ) : (
            messages.map((msg) => (
              <View
                key={msg.id}
                style={[
                  styles.bubbleWrap,
                  msg.isMine ? styles.alignRight : styles.alignLeft,
                ]}>
                {!msg.isMine ? (
                  <Text style={[Typography.captionBold, { color: theme.mutedText }]}>
                    {msg.senderName}
                  </Text>
                ) : null}
                <View
                  style={[
                    styles.bubble,
                    msg.isMine ? styles.bubbleMine : styles.bubbleTheirs,
                    {
                      backgroundColor: msg.isMine ? theme.heroSurface : theme.surface,
                      borderColor: msg.isMine ? theme.heroSurface : theme.border,
                    },
                  ]}>
                  <Text
                    style={[
                      Typography.body,
                      { color: msg.isMine ? theme.onHeroSurface : theme.text },
                    ]}>
                    {msg.text}
                  </Text>
                </View>
                <View style={styles.metaRow}>
                  <Text style={[Typography.caption, { color: theme.mutedText }]}>
                    {formatRelativeTime(msg.createdAt)}
                  </Text>
                  {msg.isMine ? (
                    <Ionicons
                      name={
                        msg.deliveryLabel === 'Delivered'
                          ? 'checkmark-done'
                          : msg.deliveryLabel === 'Sent'
                          ? 'checkmark'
                          : 'time-outline'
                      }
                      size={14}
                      color={
                        msg.deliveryLabel === 'Delivered' ? theme.success : theme.mutedText
                      }
                    />
                  ) : null}
                </View>
              </View>
            ))
          )}
        </ScrollView>

        <View
          style={[
            styles.composer,
            { backgroundColor: theme.surface, borderTopColor: theme.border },
          ]}>
          <TextInput
            style={[
              styles.input,
              Typography.body,
              {
                color: theme.text,
                backgroundColor: theme.background,
                borderColor: theme.border,
              },
            ]}
            placeholder="Write a message..."
            placeholderTextColor={theme.mutedText}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={1000}
          />
          <TouchableOpacity
            onPress={() => void handleSend()}
            disabled={!draft.trim() || sending}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            style={[
              styles.sendBtn,
              {
                backgroundColor: theme.primary,
                opacity: !draft.trim() || sending ? 0.45 : 1,
              },
            ]}>
            <Ionicons name="send" size={20} color={theme.onPrimary} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerPad: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  messagesContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
    flexGrow: 1,
  },
  bubbleWrap: {
    maxWidth: '82%',
    gap: Spacing.xs,
  },
  alignRight: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  alignLeft: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  bubble: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  bubbleMine: {
    borderBottomRightRadius: Spacing.xs,
  },
  bubbleTheirs: {
    borderBottomLeftRadius: Spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderTopWidth: 1,
  },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 110,
    borderRadius: Radius.xl,
    borderWidth: 1,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  sendBtn: {
    width: 48,
    height: 48,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
