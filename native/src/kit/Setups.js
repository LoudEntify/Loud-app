// Saved setups: the list an artist starts from, and the sheet that
// saves one.
//
// Korey, 1 Dec: "the ability to save all the settings made in kit
// check to be used for other shows. Save with editable name and
// date/time stamp."
//
// lib/kitSetup.js holds what a setup is; src/kitSetups.js keeps the
// list on the device. These two draw them.
import { useState } from 'react';
import { View, ScrollView, KeyboardAvoidingView } from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, face, text, KEYBOARD_BEHAVIOR, KEYBOARD_OFFSET } from '../ui';
import { SETUP_NAME_MAX, cleanSetupName, describeSetup, stampLine, stampText } from '@loud/lib/kitSetup.js';
import { Panel, Pill, kitText } from './KitChrome';
import { glow } from '../ui/Float';

const nameBox = (dark) => ({
  height: 52, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14,
  fontFamily: face.regular, fontSize: 18,
  borderColor: dark ? 'rgba(253,255,252,0.6)' : color.ink,
  color: dark ? color.porcelain : color.ink,
  backgroundColor: dark ? 'rgba(1,22,39,0.6)' : color.porcelain,
});

/**
 * The start of kit check when there is something saved: pick one, or
 * start fresh. Using one fills every step in; the artist still walks
 * through them, because a setup remembers settings, not whether the
 * phone is plugged in tonight.
 */
export function SavedSetups({ setups, onUse, onRename, onDelete, onFresh, busyId, error }) {
  const insets = useSafeAreaInsets();
  const [renaming, setRenaming] = useState(null);     // { id, name }
  const [deleting, setDeleting] = useState(null);     // id awaiting a second tap

  const commitRename = () => {
    const clean = cleanSetupName(renaming?.name);
    if (renaming && clean) onRename(renaming.id, clean);
    setRenaming(null);
  };

  return (
    <KeyboardAvoidingView behavior={KEYBOARD_BEHAVIOR} keyboardVerticalOffset={KEYBOARD_OFFSET} style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Panel testID="kit-setups" style={{ maxHeight: '72%' }}>
        <Text style={kitText.title}>Start from a saved setup</Text>
        {error ? <Text style={[kitText.body, { color: color.orange }]} accessibilityRole="alert" testID="kit-setups-error">{error}</Text> : null}
        <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
          {setups.map((s) => {
            const editing = renaming?.id === s.id;
            const confirming = deleting === s.id;
            return (
              <View key={s.id} testID={`kit-setup-${s.id}`} style={{ padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(253,255,252,0.4)', gap: 10 }}>
                {editing ? (
                  <TextInput
                    value={renaming.name}
                    onChangeText={(name) => setRenaming({ id: s.id, name })}
                    onSubmitEditing={commitRename}
                    maxLength={SETUP_NAME_MAX}
                    autoFocus
                    selectTextOnFocus
                    returnKeyType="done"
                    accessibilityLabel="Name of this setup"
                    testID="kit-setup-rename-input"
                    style={nameBox(true)}
                  />
                ) : (
                  <View style={{ gap: 2 }}>
                    <Text style={kitText.heading} numberOfLines={2}>{s.name}</Text>
                    <Text style={kitText.small}>{stampLine(s.savedAt)}</Text>
                    <Text style={kitText.small} numberOfLines={5}>{describeSetup(s).join(' · ')}</Text>
                  </View>
                )}
                {editing ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pill onPress={() => setRenaming(null)} height={44} style={{ flex: 1 }}>Cancel</Pill>
                    <Pill kind="go" onPress={commitRename} disabled={!cleanSetupName(renaming.name)} height={44} style={{ flex: 1 }} testID="kit-setup-rename-save">Save name</Pill>
                  </View>
                ) : confirming ? (
                  <View style={{ gap: 8 }}>
                    <Text style={kitText.small}>Delete this setup? Your library and your settings are not touched.</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pill onPress={() => setDeleting(null)} height={44} style={{ flex: 1 }}>Keep it</Pill>
                      <Pill onPress={() => { setDeleting(null); onDelete(s.id); }} height={44} style={{ flex: 1, backgroundColor: color.red, borderColor: color.red }} testID="kit-setup-delete-confirm">Delete</Pill>
                    </View>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pill kind="go" onPress={() => onUse(s)} disabled={Boolean(busyId)} height={44} style={{ flex: 1 }} testID="kit-setup-use">{busyId === s.id ? 'Loading' : 'Use'}</Pill>
                    <Pill onPress={() => setRenaming({ id: s.id, name: s.name })} disabled={Boolean(busyId)} height={44} testID="kit-setup-rename">Rename</Pill>
                    <Pill onPress={() => setDeleting(s.id)} disabled={Boolean(busyId)} height={44} testID="kit-setup-delete">Delete</Pill>
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
        <Text style={kitText.small}>A saved setup fills in every step. You still walk through them, so you can see each one is right tonight.</Text>
      </Panel>
      <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 8) + 12 }}>
        <Pill onPress={onFresh} disabled={Boolean(busyId)} height={52} testID="kit-setups-fresh">Start fresh</Pill>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * The sheet from the last step. The name is the one thing to type; the
 * date and time are added. What it will hold is listed, so nobody saves
 * a setup and finds out later what was not in it.
 */
export function SaveSetupSheet({ draft, defaultName, onSave, onCancel, saving, error }) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(defaultName);
  const clean = cleanSetupName(name);
  const lines = describeSetup({ ...draft, id: 'draft', name: clean || 'Draft', savedAt: Date.now() });
  return (
    <KeyboardAvoidingView behavior={KEYBOARD_BEHAVIOR} keyboardVerticalOffset={KEYBOARD_OFFSET} style={{ flex: 1, justifyContent: 'flex-end' }}>
      <View
        accessibilityViewIsModal
        accessibilityLabel="Save this setup"
        testID="kit-save-sheet"
        style={{ backgroundColor: color.porcelain, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 22, paddingBottom: Math.max(insets.bottom, 8) + 14, gap: 16 }}
      >
        <View style={{ gap: 4 }}>
          <Text style={[text.screenTitle, { fontSize: 26, lineHeight: 30 }]}>Save this setup</Text>
          <Text style={[text.supporting, { fontSize: 16 }]}>Use it again for another show, so kit check starts with everything already set.</Text>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 16, color: color.ink }}>Name</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            maxLength={SETUP_NAME_MAX}
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={() => { if (clean && !saving) onSave(clean); }}
            accessibilityLabel="Name of this setup"
            testID="kit-save-name"
            style={nameBox(false)}
          />
          <Text style={[text.supporting, { fontSize: 16 }]}>{stampText(Date.now())}. The date and time are added for you.</Text>
        </View>

        <View style={{ padding: 14, borderRadius: 12, backgroundColor: 'rgba(1,22,39,0.07)', gap: 6 }}>
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 16, color: color.ink }}>What is saved</Text>
          {lines.map((l) => <Text key={l} style={{ fontFamily: face.regular, fontSize: 16, color: color.ink }}>{l}</Text>)}
        </View>

        {error ? <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.red }} accessibilityRole="alert">{error}</Text> : null}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pill onPress={onCancel} height={52} style={{ flex: 1, ...glow('ink', { radius: 14 }) }} testID="kit-save-cancel">
            <Text style={{ fontFamily: face.regular, fontSize: 18, color: color.ink }}>Cancel</Text>
          </Pill>
          <Pill kind="go" onPress={() => onSave(clean)} disabled={!clean || saving} height={52} style={{ flex: 1 }} testID="kit-save-confirm">
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 18, color: color.ink }}>{saving ? 'Saving' : 'Save'}</Text>
          </Pill>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
