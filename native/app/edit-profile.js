// Edit profile: the picture, the name, a line about you, and genres.
//
// Korey, 1 Jan 2027: "On the app, the artist is not able to include
// and/or change profile picture, edit profile name, etc." The name and
// bio could be changed under Settings, Account, where nobody looked, and
// the picture could not be changed from the phone at all. This is one
// screen for all of it, opened from the top of the profile.
//
// Written straight to `profiles` under row-level security, as the website
// writes it. The @username is not changed here: profile links use it.
import { useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text } from '../src/ui/Text';
import { router } from 'expo-router';
import { goBack } from '../src/nav';
import { Screen, Avatar, Field, Button, Chip, ScreenHeader, ErrorPanel, Skeleton, color, space, text } from '../src/ui';
import { supabase, useSession, refreshProfile } from '../src/session';
import { canPickPicture, pickPicture, uploadPicture } from '../src/avatarUpload';
import { GENRES } from '@loud/lib/genres.js';

export default function EditProfile() {
  const { session, profile, loading } = useSession();
  const userId = session?.user?.id || null;
  const [form, setForm] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(null);     // 'photo' | 'save'
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const artist = profile?.role === 'artist';

  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session]);

  useEffect(() => {
    if (!profile || form) return;
    setForm({ display_name: profile.display_name || '', bio: profile.bio || '', genres: Array.isArray(profile.genres) ? profile.genres : [] });
    setPhoto(profile.avatar_url || null);
  }, [profile, form]);

  const change = (patch) => { setSaved(false); setForm((f) => ({ ...f, ...patch })); };

  async function write(fields) {
    const { error: e } = await supabase().from('profiles').update(fields).eq('id', userId);
    if (!e) refreshProfile();
    return !e;
  }

  // The picture is saved as soon as it is picked, as on the website.
  async function changePicture() {
    setError(null);
    const asset = await pickPicture();
    if (!asset) return;
    setBusy('photo');
    const up = await uploadPicture(userId, asset);
    if (up.error) setError(up.error);
    else if (await write({ avatar_url: up.url })) setPhoto(up.url);
    else setError('The picture uploaded but was not saved. Try again.');
    setBusy(null);
  }

  async function removePicture() {
    setError(null); setBusy('photo');
    if (await write({ avatar_url: null })) {
      setPhoto(null);
      await supabase().storage.from('avatars').remove([`${userId}/avatar`]).catch(() => {});
    } else setError('That did not save. Try again.');
    setBusy(null);
  }

  async function save() {
    const name = (form.display_name || '').trim();
    if (!name) { setError('A name is needed: it is what people see on your shows.'); return; }
    setBusy('save'); setError(null);
    const ok = await write({ display_name: name, bio: (form.bio || '').trim() || null, genres: form.genres || [] });
    setBusy(null);
    if (!ok) { setError('That did not save. Try again.'); return; }
    setSaved(true);
  }

  return (
    <Screen plain>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 52, paddingBottom: 80, gap: space.xl }}>
        <ScreenHeader title="Edit profile" onBack={() => goBack('/profile')} />
        <View style={{ paddingHorizontal: space.screenEdge, gap: space.xl }}>
          {error ? <ErrorPanel title="That did not work" body={error} /> : null}
          {!form ? (
            <Skeleton width="100%" height={240} radius={16} />
          ) : (
            <>
              <View style={{ alignItems: 'center', gap: space.m }}>
                <Avatar src={photo} name={form.display_name} size={132} testID="edit-avatar" />
                <Button kind="main" size="medium" busy={busy === 'photo'} disabled={!canPickPicture} onPress={changePicture} testID="change-picture">
                  {photo ? 'Change picture' : 'Add a picture'}
                </Button>
                {photo ? <Button kind="destructive" size="medium" disabled={busy !== null} onPress={removePicture} testID="remove-picture">Remove picture</Button> : null}
                {!canPickPicture ? <Text style={text.supporting}>Update the app to change your picture.</Text> : null}
              </View>

              <Field label="Name" value={form.display_name} onChangeText={(v) => change({ display_name: v })} placeholder="The name on your shows" maxLength={60} testID="profile-name" />
              <Field label="About you" value={form.bio} onChangeText={(v) => change({ bio: v })} placeholder="A line or two" multiline maxLength={500} inputStyle={{ height: 110, paddingTop: 12, textAlignVertical: 'top' }} testID="profile-bio" />

              {artist ? (
                <View style={{ gap: space.sm }}>
                  <Text style={[text.supporting, { fontWeight: '700', color: color.ink }]}>Genres</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.m }}>
                    {GENRES.map((g) => {
                      const on = form.genres.includes(g);
                      return (
                        <Chip key={g} role="checkbox" selected={on} onPress={() => change({ genres: on ? form.genres.filter((x) => x !== g) : [...form.genres, g] })}>{g}</Chip>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <Text style={text.supporting}>@{profile?.username} is your link name and stays as it is.</Text>
              <Button kind="main" busy={busy === 'save'} onPress={save} testID="profile-save">{saved ? 'Saved' : 'Save profile'}</Button>
            </>
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}
