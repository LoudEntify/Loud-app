// react-native-youtube-iframe, as a box: the walk does not play YouTube.
import React from 'react';
import { View } from 'react-native';
export default React.forwardRef(function YoutubePlayer({ width, height }, ref) { React.useImperativeHandle(ref, () => ({ getCurrentTime: async () => 0 })); return <View style={{ width, height, backgroundColor: '#000' }} testID="youtube-player" />; });
